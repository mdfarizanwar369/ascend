const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { Client } = require("pg");

const fixture = [
  { uid: "qa-platform-owner", email: "platform-owner@example.test", role: "owner", name: "Platform Owner" },
  { uid: "qa-member", email: "member@example.test", role: "client", name: "Gym Member" },
  { uid: "qa-gym-owner", email: "gym-owner@example.test", role: "owner", name: "Gym Owner" }
];
const password = "local-simulator-only-qa";
const projectId = "demo-ascend-ios-qa";
const replace = (file, from, to) => {
  const original = fs.readFileSync(file, "utf8");
  assert.ok(original.includes(from), `Cannot prepare ${file}`);
  fs.writeFileSync(file, original.replace(from, to));
};

async function run() {
  assert.equal(process.env.GOOGLE_CLOUD_PROJECT, projectId);
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:9099");
  assert.equal(process.env.DATABASE_URL, "postgresql://iosqa@127.0.0.1:55471/ascendqa");
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await fetch("http://127.0.0.1:9099/");
      break;
    } catch {
      if (attempt === 59) throw new Error("Firebase emulator did not start");
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  const auth = getAuth(initializeApp({ projectId }));
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    for (const { uid, email, role, name } of fixture) {
      await auth.createUser({ uid, email, password, displayName: name, emailVerified: true });
      await client.query("insert into users(firebase_uid,email,full_name,primary_role) values($1,$2,$3,$4)", [uid, email, name, role]);
    }
  } finally {
    await client.end();
  }

  replace("frontend/src/lib/firebase.ts", "browserLocalPersistence, getAuth", "browserLocalPersistence, connectAuthEmulator, getAuth");
  replace("frontend/src/lib/firebase.ts", "const auth = getAuth(firebaseApp);",
    'const auth = getAuth(firebaseApp);\n  if (!auth.emulatorConfig) connectAuthEmulator(auth, window.location.origin, { disableWarnings: true });');
  replace("frontend/next.config.mjs", "    return [\n      ...(apiProxyOrigin", `    return [
      { source: "/identitytoolkit.googleapis.com/:path*", destination: "http://127.0.0.1:9099/identitytoolkit.googleapis.com/:path*" },
      { source: "/securetoken.googleapis.com/:path*", destination: "http://127.0.0.1:9099/securetoken.googleapis.com/:path*" },
      ...(apiProxyOrigin`);
  replace("frontend/src/components/AuthStateGuard.tsx", '  "/login",', '  "/login",\n  "/iphone-qa",');
  replace("frontend/src/app/training-3d/page.tsx",
    'import type { Metadata } from "next";',
    'import type { Metadata } from "next";\nimport { NativeReplayQa } from "../iphone-qa/runner";');
  replace("frontend/src/app/training-3d/page.tsx",
    'return <Training3DGate',
    'return <><NativeReplayQa /><Training3DGate');
  replace("frontend/src/app/training-3d/page.tsx", 'exercise} />;', 'exercise} /></>;');
  fs.mkdirSync("frontend/src/app/iphone-qa", { recursive: true });
  for (const file of ["page.tsx", "runner.tsx"]) {
    fs.copyFileSync(path.join(__dirname, file), `frontend/src/app/iphone-qa/${file}`);
  }
  fs.mkdirSync("frontend/src/app/iphone-qa-report", { recursive: true });
  fs.copyFileSync(path.join(__dirname, "report.ts"), "frontend/src/app/iphone-qa-report/route.ts");
  require("node:child_process").execFileSync(process.execPath, ["scripts/prepare-pose-replay.cjs"], { cwd: "frontend", stdio: "inherit" });
}

run().catch(error => { console.error(error); process.exitCode = 1; });
