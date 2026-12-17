/**
 * Choosing Evactis's package signing key for one packaging run (ADR 0030): the key file
 * (its text only; Studio never keeps the path) and its passphrase. The key is opened in
 * memory when the package is made and forgotten with the dialog.
 */
import {
  KeyPassphraseError,
  openKeyFile,
  parseKeyFile,
  type SigningKey,
} from '@evactis-3dworkflow/package-format';
import { useId, useState } from 'react';
import { api } from '../api.ts';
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
