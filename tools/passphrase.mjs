/**
 * Asks for a passphrase on the terminal without echoing it, or takes it from
 * EVX_SIGNING_PASSPHRASE (CI and scripted runs). Local only.
 */
import { createInterface } from 'node:readline';

export async function askPassphrase(prompt, twice = false) {
  const fromEnv = process.env.EVX_SIGNING_PASSPHRASE;
  if (fromEnv !== undefined) return fromEnv;
  if (!process.stdin.isTTY) throw new Error('Set EVX_SIGNING_PASSPHRASE or run in a terminal');
  const once = (q) =>
    new Promise((done) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
      rl._writeToOutput = (s) => {
        if (s.startsWith(q)) process.stdout.write(q);
      };
      rl.question(q, (answer) => {
        rl.close();
        process.stdout.write('\n');
        done(answer);
      });
    });
  const first = await once(prompt);
  if (twice && (await once('Again: ')) !== first) throw new Error('The passphrases differ');
  return first;
}
