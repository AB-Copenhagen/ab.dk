#!/usr/bin/env node
// One-off migration: pushes the 5 myab FAQ items currently hardcoded as
// FALLBACK_FAQ_ITEMS in src/pages/myab.astro + src/pages/en/myab.astro
// (captured below) into Strapi's new `faq-entry` content type, category
// "myab", so the page switches from the hardcoded array to fetchFaqEntries()
// without losing content.
//
// Idempotent: upserts by category+question (da), so it's safe to re-run.
//
// Usage: node --env-file=.env.local scripts/seed-faq-entries.mjs
//   (requires STRAPI_URL and a write-scoped STRAPI_API_TOKEN in .env.local)

const STRAPI_URL = (process.env.STRAPI_URL ?? 'http://localhost:1337').replace(
  /\/$/,
  ''
);
const STRAPI_API_TOKEN = process.env.STRAPI_API_TOKEN;

if (!STRAPI_API_TOKEN) {
  console.error(
    'Missing STRAPI_API_TOKEN. Run with: node --env-file=.env.local scripts/seed-faq-entries.mjs'
  );
  process.exit(1);
}

// Captured from FALLBACK_FAQ_ITEMS in src/pages/myab.astro + src/pages/en/myab.astro.
const FAQ_ENTRIES = [
  {
    category: 'myab',
    da: {
      question: 'Hvordan opretter jeg et medlemskab?',
      answer:
        'Opret en profil her på ab.dk eller i MyAB-appen, og vælg det niveau, der passer til dig — Starter, Plus eller Premium. Appen følger med som en del af medlemskabet, uanset hvor du starter.',
    },
    en: {
      question: 'How do I set up a membership?',
      answer:
        "Create a profile here on ab.dk or in the MyAB app, and choose the tier that's right for you — Starter, Plus or Premium. The app comes as part of the membership either way.",
    },
  },
  {
    category: 'myab',
    da: {
      question: 'Kan jeg skifte niveau senere?',
      answer:
        'Ja. Du kan til enhver tid opgradere eller nedgradere dit medlemskab på din konto — ændringen gælder fra din næste betalingsperiode.',
    },
    en: {
      question: 'Can I change tiers later?',
      answer:
        'Yes. You can upgrade or downgrade your membership from your account at any time — the change takes effect from your next billing period.',
    },
  },
  {
    category: 'myab',
    da: {
      question: 'Er der binding?',
      answer:
        'Nej, der er ingen binding. Du kan opsige dit medlemskab når som helst, og det fortsætter frem til udgangen af den betalte periode.',
    },
    en: {
      question: 'Is there a commitment period?',
      answer:
        "No, there's no commitment. You can cancel your membership any time, and it stays active until the end of the period you've already paid for.",
    },
  },
  {
    category: 'myab',
    da: {
      question: 'Gælder min kampbillet til pokalkampe?',
      answer:
        'Nej — Plus-billetten gælder kun hjemmekampe i ligaen. Premium-medlemmer får adgang til alle hjemmekampe, inklusive pokalkampe.',
    },
    en: {
      question: 'Does my match ticket cover cup matches?',
      answer:
        'No — the Plus ticket only covers league home games. Premium members get access to every home game, including cup matches.',
    },
  },
  {
    category: 'myab',
    da: {
      question: 'Hvor får jeg mit fysiske medlemskort?',
      answer:
        'Som Premium-medlem modtager du dit Memorial-medlemskort med posten, når din første betaling er gennemført.',
    },
    en: {
      question: 'How do I get my physical membership card?',
      answer:
        "As a Premium member, you'll receive your Memorial Membership Card by post once your first payment has gone through.",
    },
  },
];

function authHeaders(extra = {}) {
  return { Authorization: `Bearer ${STRAPI_API_TOKEN}`, ...extra };
}

async function strapiJson(pathname, options = {}) {
  const res = await fetch(`${STRAPI_URL}${pathname}`, {
    ...options,
    headers: authHeaders({
      'Content-Type': 'application/json',
      ...options.headers,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `${options.method ?? 'GET'} ${pathname} -> ${res.status} ${await res.text()}`
    );
  }
  return res.status === 204 ? null : res.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `status=draft` (not `published`) — every document has a draft version, but
// not necessarily a published one, so this is the only status filter
// guaranteed to find a document regardless of whether an earlier run
// created it but failed before publishing.
async function findExistingFaqEntryId(category, question) {
  const res = await strapiJson(
    `/api/faq-entries?filters[category][$eq]=${category}&filters[question][$eq]=${encodeURIComponent(question)}&locale=da&status=draft`
  );
  return res.data[0]?.documentId ?? null;
}

// `status=published` on the write itself both creates/updates AND publishes
// in one call — Strapi's public content-api (token-auth) routes don't expose
// the content-manager's /actions/publish endpoint (that's admin-session-only).
async function upsertLocalized(existingId, daData, enData) {
  let documentId;
  if (existingId) {
    await strapiJson(
      `/api/faq-entries/${existingId}?locale=da&status=published`,
      {
        method: 'PUT',
        body: JSON.stringify({ data: daData }),
      }
    );
    documentId = existingId;
  } else {
    const created = await strapiJson(
      '/api/faq-entries?locale=da&status=published',
      {
        method: 'POST',
        body: JSON.stringify({ data: daData }),
      }
    );
    documentId = created.data.documentId;
  }
  await strapiJson(
    `/api/faq-entries/${documentId}?locale=en&status=published`,
    {
      method: 'PUT',
      body: JSON.stringify({ data: enData }),
    }
  );
  return documentId;
}

async function seedOne(entry, sortOrder) {
  console.log(`\n${entry.da.question}`);

  const daData = { category: entry.category, sortOrder, ...entry.da };
  const enData = { category: entry.category, sortOrder, ...entry.en };

  const existingId = await findExistingFaqEntryId(
    entry.category,
    entry.da.question
  );
  const documentId = await upsertLocalized(existingId, daData, enData);
  console.log(`  ${existingId ? 'updated' : 'created'} entry (${documentId})`);
}

let ok = 0;
let failed = 0;
for (const [index, entry] of FAQ_ENTRIES.entries()) {
  try {
    await seedOne(entry, index * 10);
    ok++;
  } catch (err) {
    failed++;
    console.error(`  FAILED: ${err.message}`);
  }
  await sleep(500);
}

console.log(`\nDone. ${ok} seeded, ${failed} failed.`);
if (failed > 0) process.exit(1);
