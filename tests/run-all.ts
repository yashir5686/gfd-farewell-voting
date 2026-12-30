import assert from "node:assert/strict";
import { createFirestoreAdapter } from "../src/lib/db/firestore-adapter";
import { createInMemoryFirestore } from "./mock-firestore";
import {
  createSignedToken,
  generateReceiptCode,
  hashFingerprint,
  hashIpAddress,
  sha256Hex,
  verifySignedToken,
} from "../src/lib/crypto";
import { detectImageMime, entityIdSchema, escapeCsvCell } from "../src/lib/validation";

const SECRET = "test-secret-0123456789abcdef0123456789abcdef";

function logPass(name: string) {
  console.log(`  PASS  ${name}`);
}

async function main() {
  console.log("\n=== GFD Farewell Voting Platform — Firebase Firestore & Security Test Suite ===\n");

  // --- Crypto & Validation Unit Checks ---
  const signed = createSignedToken(SECRET);
  assert.ok(verifySignedToken(SECRET, signed), "Valid signed token must verify");
  assert.equal(
    verifySignedToken(SECRET, signed.slice(0, -1) + (signed.endsWith("a") ? "b" : "a")),
    null,
    "Tampered token must fail"
  );
  assert.equal(verifySignedToken("wrong-secret", signed), null, "Wrong secret must fail");
  logPass("HMAC signed voter/device token verification & tamper rejection");

  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvCell('A, "B"'), '"A, ""B"""');
  logPass("CSV formula-injection neutralization");

  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(detectImageMime(fakePng)?.mime, "image/png");
  const fakeScript = Buffer.from("<script>alert(1)</script>not an image");
  assert.equal(detectImageMime(fakeScript, true), null);
  const evilSvg = Buffer.from('<svg onload="alert(1)"><circle/></svg>');
  assert.equal(detectImageMime(evilSvg, true), null);
  logPass("Image magic-byte & SVG XSS validation");

  assert.equal(entityIdSchema.safeParse("AbCdEf1234567890xyz").success, true);
  assert.equal(entityIdSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success, true);
  assert.equal(entityIdSchema.safeParse("../admin").success, false);
  logPass("Firestore document ID & UUID validation blocks path traversal");

  // --- Transactional Firestore Adapter Tests ---
  const db = createInMemoryFirestore();
  const adapter = createFirestoreAdapter(db);

  // Seed admin user record directly in Firestore
  const adminId = "admin-uid-test-001";
  await db.collection("admin_users").doc(adminId).set({
    id: adminId,
    email: "admin@ghorifashion.test",
    full_name: "GFD Test Admin",
    role: "super_admin",
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  const admin = await adapter.getAdminById(adminId);
  assert.equal(admin?.is_active, true);
  logPass("Firestore admin allowlist lookup & initial session provisioning");

  // 1. Contestant CRUD & reordering
  const c1 = await adapter.createContestant({
    name: "Contestant Alpha",
    subtitle: "Bridal Gold",
    bio: null,
    photo_url: null,
    photo_storage_path: null,
    display_order: 1,
    is_active: true,
    created_by: adminId,
  });
  const c2 = await adapter.createContestant({
    name: "Contestant Beta",
    subtitle: "Midnight Velvet",
    bio: null,
    photo_url: null,
    photo_storage_path: null,
    display_order: 2,
    is_active: true,
    created_by: adminId,
  });
  const c3 = await adapter.createContestant({
    name: "Contestant Gamma",
    subtitle: "Ivory Silk",
    bio: null,
    photo_url: null,
    photo_storage_path: null,
    display_order: 3,
    is_active: true,
    created_by: adminId,
  });
  const c4 = await adapter.createContestant({
    name: "Contestant Delta",
    subtitle: "Inactive Test",
    bio: null,
    photo_url: null,
    photo_storage_path: null,
    display_order: 4,
    is_active: false,
    created_by: adminId,
  });
  await adapter.updateContestant(c2.id, { subtitle: "Updated Midnight Velvet" });
  const reordered = await adapter.reorderContestants([c3.id, c1.id, c2.id, c4.id]);
  assert.equal(reordered[0].id, c3.id);
  logPass("Contestant CRUD & batch reordering");

  // 2. Reject ballot before voting starts
  const session0 = await adapter.getCurrentSession();
  assert.equal(session0.status, "draft");
  const preVote = await adapter.castBallotAtomic({
    sessionId: session0.id,
    cookieTokenHash: sha256Hex("pre-cookie"),
    deviceTokenHash: sha256Hex("pre-device"),
    browserFingerprintHash: hashFingerprint(SECRET, "pre-fp-123456"),
    ipHash: hashIpAddress(SECRET, "10.0.0.1"),
    userAgentHash: sha256Hex("ua-1"),
    contestantIds: [c1.id, c2.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(preVote.ok, false);
  assert.equal(preVote.code, "VOTING_NOT_ACTIVE");
  logPass("Rejects votes before voting session starts");

  // 3. Start voting session (5 minutes server clock)
  const nowIso = await adapter.getServerNow();
  const endsIso = new Date(new Date(nowIso).getTime() + 300_000).toISOString();
  const session = await adapter.updateSession(session0.id, {
    status: "active",
    started_at: nowIso,
    ends_at: endsIso,
    has_ever_started: true,
    results_status: "hidden",
  });
  assert.equal(session.status, "active");
  logPass("Starts synchronized 5-minute voting session on server clock");

  // 4. Min 2 votes requirement
  const tooFew = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("c-few"),
    deviceTokenHash: sha256Hex("d-few"),
    browserFingerprintHash: hashFingerprint(SECRET, "fp-few-123456"),
    ipHash: hashIpAddress(SECRET, "10.0.0.2"),
    userAgentHash: sha256Hex("ua-1"),
    contestantIds: [c1.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(tooFew.ok, false);
  assert.equal(tooFew.code, "INVALID_VOTE_COUNT");
  logPass("Rejects ballots with fewer than 2 votes");

  // 5. Max 3 votes requirement
  const tooMany = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("c-many"),
    deviceTokenHash: sha256Hex("d-many"),
    browserFingerprintHash: hashFingerprint(SECRET, "fp-many-123456"),
    ipHash: hashIpAddress(SECRET, "10.0.0.2"),
    userAgentHash: sha256Hex("ua-1"),
    contestantIds: [c1.id, c2.id, c3.id, c4.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.code, "INVALID_VOTE_COUNT");
  logPass("Rejects ballots with more than 3 votes");

  // 6. Duplicate contestant within single ballot
  const dupContestant = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("c-dupc"),
    deviceTokenHash: sha256Hex("d-dupc"),
    browserFingerprintHash: hashFingerprint(SECRET, "fp-dupc-123456"),
    ipHash: hashIpAddress(SECRET, "10.0.0.2"),
    userAgentHash: sha256Hex("ua-1"),
    contestantIds: [c1.id, c1.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(dupContestant.ok, false);
  assert.equal(dupContestant.code, "DUPLICATE_CONTESTANT");
  logPass("Rejects duplicate votes for the same contestant");

  // 7. Inactive contestant rejected
  const inactiveVote = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("c-inactive"),
    deviceTokenHash: sha256Hex("d-inactive"),
    browserFingerprintHash: hashFingerprint(SECRET, "fp-inact-12345"),
    ipHash: hashIpAddress(SECRET, "10.0.0.2"),
    userAgentHash: sha256Hex("ua-1"),
    contestantIds: [c1.id, c4.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(inactiveVote.ok, false);
  assert.equal(inactiveVote.code, "INVALID_CONTESTANT");
  logPass("Rejects votes for inactive contestants");

  // 8. Valid 2-vote ballot + duplicate cookie & cleared-cookie device_lock blocking
  const sharedWifiIp = hashIpAddress(SECRET, "203.0.113.10");
  const cookieA = sha256Hex("attendee-A-cookie");
  const deviceA = sha256Hex("attendee-A-device");
  const fpA = hashFingerprint(SECRET, "iphone-15-safari-asia-karachi");
  const uaA = sha256Hex("Mozilla/5.0 iPhone Safari");

  const okA = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: cookieA,
    deviceTokenHash: deviceA,
    browserFingerprintHash: fpA,
    ipHash: sharedWifiIp,
    userAgentHash: uaA,
    contestantIds: [c1.id, c2.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(okA.ok, true);
  assert.equal(okA.voteCount, 2);

  const dupCookie = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: cookieA,
    deviceTokenHash: sha256Hex("different-device"),
    browserFingerprintHash: hashFingerprint(SECRET, "different-fp-999"),
    ipHash: hashIpAddress(SECRET, "198.51.100.5"),
    userAgentHash: uaA,
    contestantIds: [c1.id, c3.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(dupCookie.ok, false);
  assert.equal(dupCookie.code, "ALREADY_VOTED");

  const dupDevice = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("cleared-cookie-new"),
    deviceTokenHash: deviceA,
    browserFingerprintHash: hashFingerprint(SECRET, "different-fp-999"),
    ipHash: hashIpAddress(SECRET, "198.51.100.5"),
    userAgentHash: uaA,
    contestantIds: [c2.id, c3.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(dupDevice.ok, false);
  assert.equal(dupDevice.code, "ALREADY_VOTED");
  logPass("Valid 2-vote ballot accepted; repeat cookie & cleared-cookie device_lock blocked");

  // 9. Shared Wi-Fi identical phone allowed & flagged in balanced mode
  const samePhoneOtherGuest = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("guest-B-cookie"),
    deviceTokenHash: sha256Hex("guest-B-device"),
    browserFingerprintHash: fpA,
    ipHash: sharedWifiIp,
    userAgentHash: uaA,
    contestantIds: [c1.id, c2.id, c3.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(samePhoneOtherGuest.ok, true);
  assert.ok(samePhoneOtherGuest.riskFlags?.includes("shared_fingerprint_ip_ua"));
  logPass("Shared Wi-Fi identical phone allowed & flagged in balanced mode");

  // Strict fingerprint mode blocks matching FP+IP+UA
  await adapter.updateSession(session.id, { strict_fingerprint_mode: true });
  const strictBlocked = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("guest-C-cookie"),
    deviceTokenHash: sha256Hex("guest-C-device"),
    browserFingerprintHash: fpA,
    ipHash: sharedWifiIp,
    userAgentHash: uaA,
    contestantIds: [c1.id, c3.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(strictBlocked.ok, false);
  assert.equal(strictBlocked.code, "POSSIBLE_DUPLICATE_BLOCKED");
  await adapter.updateSession(session.id, { strict_fingerprint_mode: false });
  logPass("Strict fingerprint mode blocks matching FP+IP+UA");

  // 10. Concurrency race-condition test: 10 simultaneous ballots from SAME voter
  const raceCookie = sha256Hex("race-condition-cookie");
  const raceDevice = sha256Hex("race-condition-device");
  const raceResults = await Promise.all(
    Array.from({ length: 10 }, () =>
      adapter.castBallotAtomic({
        sessionId: session.id,
        cookieTokenHash: raceCookie,
        deviceTokenHash: raceDevice,
        browserFingerprintHash: hashFingerprint(SECRET, "race-fp-123456"),
        ipHash: hashIpAddress(SECRET, "10.9.9.9"),
        userAgentHash: uaA,
        contestantIds: [c1.id, c2.id, c3.id],
        receiptCode: generateReceiptCode(),
        ipRetentionHours: 48,
      })
    )
  );
  assert.equal(raceResults.filter((r) => r.ok).length, 1);
  assert.equal(raceResults.filter((r) => !r.ok && r.code === "ALREADY_VOTED").length, 9);
  logPass("Transactional race test: 10 simultaneous duplicate ballots -> 1 accepted, 9 blocked");

  // 11. Simulate 20 concurrent distinct attendees on shared venue Wi-Fi
  const simResults = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      adapter.castBallotAtomic({
        sessionId: session.id,
        cookieTokenHash: sha256Hex(`sim-cookie-${i}`),
        deviceTokenHash: sha256Hex(`sim-device-${i}`),
        browserFingerprintHash: hashFingerprint(SECRET, `sim-fp-unique-${i}`),
        ipHash: sharedWifiIp,
        userAgentHash: sha256Hex(`sim-ua-${i}`),
        contestantIds: i % 2 === 0 ? [c1.id, c2.id, c3.id] : [c1.id, c3.id],
        receiptCode: generateReceiptCode(),
        ipRetentionHours: 48,
      })
    )
  );
  assert.equal(simResults.filter((r) => r.ok).length, 20);
  const actualTotals = await adapter.getActualVoteTotals(session.id);
  const byId = new Map(actualTotals.map((t) => [t.contestant_id, t.actual_votes]));
  assert.equal(byId.get(c1.id), 23);
  assert.equal(byId.get(c2.id), 13);
  assert.equal(byId.get(c3.id), 22);
  assert.equal(byId.get(c4.id), 0);
  logPass("20 concurrent distinct attendees on shared Wi-Fi -> exact vote totals (23/13/22/0)");

  // 12. Voting timer expiration + late submission rejection + results stay hidden
  await db.collection("voting_sessions").doc("current").update({
    ends_at: new Date(Date.now() - 2000).toISOString(),
  });
  const lateVote = await adapter.castBallotAtomic({
    sessionId: session.id,
    cookieTokenHash: sha256Hex("late-cookie"),
    deviceTokenHash: sha256Hex("late-device"),
    browserFingerprintHash: hashFingerprint(SECRET, "late-fp-123456"),
    ipHash: hashIpAddress(SECRET, "10.0.0.99"),
    userAgentHash: uaA,
    contestantIds: [c1.id, c2.id],
    receiptCode: generateReceiptCode(),
    ipRetentionHours: 48,
  });
  assert.equal(lateVote.ok, false);
  assert.equal(lateVote.code, "VOTING_EXPIRED");
  const afterExpire = await adapter.getCurrentSession();
  assert.equal(afterExpire.status, "closed");
  assert.equal(afterExpire.results_status, "hidden");
  logPass("Expired timer auto-closes session, rejects late votes, and keeps results hidden");

  // 13. Actual vs Official results override separation + duplicate official rank blocked
  await adapter.replacePublishedResults(
    session.id,
    [
      {
        contestant_id: c2.id,
        official_rank: 1,
        award_label: "Winner",
        is_excluded: false,
        is_visible_public: true,
        override_reason: "Judges final choice",
        actual_votes_at_publish: 13,
      },
      {
        contestant_id: c3.id,
        official_rank: 2,
        award_label: "First Runner-Up",
        is_excluded: false,
        is_visible_public: true,
        override_reason: null,
        actual_votes_at_publish: 22,
      },
      {
        contestant_id: c1.id,
        official_rank: null,
        award_label: null,
        is_excluded: true,
        is_visible_public: false,
        override_reason: "Excluded from award per rule",
        actual_votes_at_publish: 23,
      },
    ],
    adminId
  );
  const actualAfterOverride = await adapter.getActualVoteTotals(session.id);
  const actualMap2 = new Map(actualAfterOverride.map((t) => [t.contestant_id, t.actual_votes]));
  assert.equal(actualMap2.get(c1.id), 23);
  assert.equal(actualMap2.get(c2.id), 13);
  await assert.rejects(() =>
    adapter.replacePublishedResults(
      session.id,
      [
        {
          contestant_id: c1.id,
          official_rank: 1,
          award_label: "Winner",
          is_excluded: false,
          is_visible_public: true,
          override_reason: null,
        },
        {
          contestant_id: c2.id,
          official_rank: 1,
          award_label: "Duplicate Winner",
          is_excluded: false,
          is_visible_public: true,
          override_reason: null,
        },
      ],
      adminId
    )
  );
  logPass("Actual vs Official results strictly separated & duplicate official ranks blocked");

  // 14. IP hash retention purge
  const ballotsSnap = await db
    .collection("voting_sessions")
    .doc(session.id)
    .collection("ballots")
    .get();
  const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
  for (const doc of ballotsSnap.docs) {
    await doc.ref.update({ ip_expires_at: pastIso });
  }
  const purgeRes = await adapter.purgeExpiredIpHashes();
  assert.ok(Number(purgeRes.ballotsPurged) > 0);
  const remaining = (
    await db.collection("voting_sessions").doc(session.id).collection("ballots").get()
  ).docs.filter((d) => d.data()?.ip_hash !== null).length;
  assert.equal(remaining, 0);
  logPass("Expired IP hash retention purge nulls ip_hash cleanly");

  // 15. Atomic Firestore rate limiter
  const rl1 = await adapter.checkRateLimit("test-bucket", 2, 60);
  const rl2 = await adapter.checkRateLimit("test-bucket", 2, 60);
  const rl3 = await adapter.checkRateLimit("test-bucket", 2, 60);
  assert.equal(rl1.allowed, true);
  assert.equal(rl2.allowed, true);
  assert.equal(rl3.allowed, false);
  logPass("Atomic Firestore transaction rate limiter enforces request caps");

  // 16. Reset voting session clears all subcollections (including device_locks) & logs audit
  const resetRes = await adapter.resetVotingSession(
    session.id,
    adminId,
    admin!.email,
    "Pre-event rehearsal reset",
    hashIpAddress(SECRET, "127.0.0.1")
  );
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.ballotsDeleted, 23);
  const sessionAfterReset = await adapter.getCurrentSession();
  assert.equal(sessionAfterReset.status, "draft");
  assert.equal(sessionAfterReset.results_status, "hidden");
  assert.equal(sessionAfterReset.has_ever_started, false);
  const locksAfterReset = await db
    .collection("voting_sessions")
    .doc(session.id)
    .collection("device_locks")
    .get();
  assert.equal(locksAfterReset.size, 0);
  const logs = await adapter.listAuditLogs(20);
  assert.ok(logs.some((l) => l.action === "session.reset"));
  logPass("Reset voting session clears ballots/votes/device_locks & writes immutable audit log");

  console.log("\nALL FIREBASE FIRESTORE & SECURITY CHECKS PASSED!\n");
}

main().catch((err) => {
  console.error("\nTEST FAILED:\n", err);
  process.exit(1);
});
