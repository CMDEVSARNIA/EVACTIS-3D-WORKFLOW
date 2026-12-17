/**
 * Choosing Evactis's package signing key for one packaging run (ADR 0030): the key file
 * (its text only; Studio never keeps the path) and its passphrase. The key is opened in
 * memory when the package is made and forgotten with the dialog.
 */
import {
  createKeyFile,
  KeyPassphraseError,
  openKeyFile,
  parseKeyFile,
  publicKeyFile,
  type SigningKey,
} from '@evactis-3dworkflow/package-format';
import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { api, isCommandError } from '../api.ts';
import { describeError } from '../format.ts';
import type { Strings } from '../i18n.ts';

export function useSigningKey(t: Strings) {
  const p = t.packaging;
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [pass, setPass] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return {
    file,
    pass,
    setPass,
    problem,
    ready: !!file && pass.length > 0,
    /** Chooses a key just made in "Create a signing key…". */
    use(f: { name: string; text: string }) {
      setProblem(null);
      setFile(f);
    },
    async choose() {
      setProblem(null);
      const f = await api.pickSigningKey(p.keyTitle, p.keyFilter).catch(() => null);
      if (!f) return;
      try {
        parseKeyFile(f.text);
        setFile(f);
      } catch {
        setFile(null);
        setProblem(p.notAKey);
      }
    },
    /** Opens the key; throws an Error with a message for the author. */
    async open(): Promise<SigningKey> {
      if (!file) throw new Error(p.noKey);
      try {
        return await openKeyFile(file.text, pass);
      } catch (e) {
        throw new Error(e instanceof KeyPassphraseError ? p.wrongKeyPassphrase : p.notAKey);
      }
    },
  };
}

export type SigningKeyState = ReturnType<typeof useSigningKey>;

export function SigningKeyField({
  t,
  state,
  disabled,
}: {
  t: Strings;
  state: SigningKeyState;
  disabled?: boolean;
}) {
  const p = t.packaging;
  const id = useId();
  return (
    <div className="grid gap-2 text-sm" data-testid="signing-key">
      <span className="font-semibold">{p.signingKey}</span>
      <p className="evx-hint">{p.signingKeyHint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="evx-cta evx-cta--ghost evx-cta--small"
          disabled={disabled}
          onClick={() => void state.choose()}
        >
          {p.chooseKey}
        </button>
        <CreateSigningKey t={t} disabled={disabled} onCreated={(f) => state.use(f)} />
        <span className="break-all opacity-80" data-testid="signing-key-file">
          {state.file?.name ?? p.noKey}
        </span>
      </div>
      {state.file && (
        <label className="grid gap-1" htmlFor={id}>
          <span>{p.keyPassphrase}</span>
          <input
            id={id}
            className="evx-field"
            type="password"
            autoComplete="off"
            value={state.pass}
            disabled={disabled}
            onChange={(e) => state.setPass(e.target.value)}
          />
        </label>
      )}
      {state.problem && (
        <p role="alert" className="evx-alert">
          {state.problem}
        </p>
      )}
    </div>
  );
}

/**
 * "Create a signing key…": makes Evactis's key pair in the page (Argon2id-sealed private
 * half, ADR 0030) and saves it with its public half beside it, so the signing station
 * needs no Node.js or repository. The passphrase is never stored.
 */
function CreateSigningKey({
  t,
  disabled,
  onCreated,
}: {
  t: Strings;
  disabled?: boolean;
  onCreated: (f: { name: string; text: string }) => void;
}) {
  const p = t.packaging;
  const year = new Date().getFullYear();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(p.keyLabelDefault(year));
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ name: string; publicText: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const short = pass.length > 0 && pass.length < 12;
  const differ = again.length > 0 && again !== pass;
  const ok = label.trim().length > 0 && pass.length >= 12 && pass === again;

  function reset(o: boolean) {
    setOpen(o);
    if (!o) {
      setPass('');
      setAgain('');
      setError(null);
      setMade(null);
      setCopied(false);
      setLabel(p.keyLabelDefault(year));
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const { file, trusted } = await createKeyFile(label.trim(), pass);
      const keyText = JSON.stringify(file, null, 2) + '\n';
      const publicText = publicKeyFile(trusted);
      const name = await api.saveSigningKey(
        p.keySaveTitle,
        `evactis-package-key-${year}.evxkey`,
        p.keyFilter,
        keyText,
        publicText,
      );
      if (!name) return;
      setPass('');
      setAgain('');
      setMade({ name, publicText });
      onCreated({ name, text: keyText });
    } catch (err) {
      setError(
        isCommandError(err)
          ? err.code === 'exists'
            ? p.keyExists
            : describeError(t, err)
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={reset}>
      <Dialog.Trigger
        className="evx-cta evx-cta--ghost evx-cta--small"
        disabled={disabled}
        data-testid="create-signing-key"
      >
        {p.createKey}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60" />
        <Dialog.Content
          className="evx-chrome fixed top-1/2 left-1/2 max-h-[92vh] w-[min(92vw,38rem)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-white/10 p-8 shadow-2xl"
          data-testid="create-signing-key-dialog"
        >
          <Dialog.Title className="evx-heading text-xl">{p.createKeyTitle}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm opacity-80">
            {p.createKeyIntro}
          </Dialog.Description>
          {made ? (
            <div className="mt-6 grid gap-4 text-sm">
              <p role="status">{p.keyCreated(made.name)}</p>
              <label className="grid gap-1">
                <span className="font-semibold">{p.publicHalf}</span>
                <textarea
                  className="evx-field font-mono text-xs"
                  readOnly
                  rows={6}
                  value={made.publicText}
                  data-testid="signing-key-public"
                />
              </label>
              <p className="evx-hint">{p.keyNext}</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  className="evx-cta evx-cta--ghost"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(made.publicText)
                      .then(() => setCopied(true))
                      .catch(() => undefined)
                  }
                >
                  {copied ? p.copied : p.copy}
                </button>
                <Dialog.Close className="evx-cta">{p.keyDone}</Dialog.Close>
              </div>
            </div>
          ) : (
            <form className="mt-6 grid gap-4 text-sm" onSubmit={create}>
              <label className="grid gap-1">
                <span className="font-semibold">{p.keyLabel}</span>
                <input
                  className="evx-field"
                  value={label}
                  maxLength={80}
                  required
                  disabled={busy}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              <label className="grid gap-1">
                <span className="font-semibold">{p.newKeyPassphrase}</span>
                <input
                  className="evx-field"
                  type="password"
                  autoComplete="new-password"
                  value={pass}
                  disabled={busy}
                  aria-invalid={short}
                  onChange={(e) => setPass(e.target.value)}
                />
                {short && <span className="evx-hint">{p.keyTooShort}</span>}
              </label>
              <label className="grid gap-1">
                <span className="font-semibold">{p.newKeyPassphraseAgain}</span>
                <input
                  className="evx-field"
                  type="password"
                  autoComplete="new-password"
                  value={again}
                  disabled={busy}
                  aria-invalid={differ}
                  onChange={(e) => setAgain(e.target.value)}
                />
                {differ && <span className="evx-hint">{p.keyNoMatch}</span>}
              </label>
              <p className="evx-hint">{p.keyWarning}</p>
              {error && (
                <p role="alert" className="evx-alert">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className="evx-cta" disabled={busy || !ok}>
                  {busy ? p.creatingKey : p.createAndSave}
                </button>
                <Dialog.Close className="evx-cta evx-cta--ghost">{t.cancel}</Dialog.Close>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
