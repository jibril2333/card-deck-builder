/**
 * Give an account a random password, for someone who forgot theirs and has no
 * passkey. Signs the account out everywhere; the new password is printed once
 * and can be changed in 设置.
 *
 *   docker exec card-deck-builder node /app/scripts-dist/reset-password.js <email>
 *   npx tsx scripts/reset-password.ts <email>
 */

import { resetPassword } from "../src/lib/auth/repo";

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error("usage: reset-password <email>");
    process.exit(2);
  }
  const password = await resetPassword(email);
  if (!password) {
    console.error(`no account for ${email}`);
    process.exit(1);
  }
  console.log(`New password: ${password}`);
}

main().catch((err) => {
  console.error("ERROR:", (err as Error).message);
  process.exit(1);
});
