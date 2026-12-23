"use client";

import { useState, useTransition } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changePasswordAction, type AuthResult } from "@/lib/auth/actions";
import {
  beginPasswordWithPasskeyAction,
  finishPasswordWithPasskeyAction,
} from "@/lib/auth/passkey-actions";
import { classifyPasskeyError } from "@/lib/auth/passkey-error";
import { MIN_PASSWORD } from "@/lib/auth/types";
import { useI18n } from "@/lib/i18n/client";

/**
 * Change this account's password: with the one in force, or — for someone who
 * signed in with a passkey because they forgot it — with the passkey again.
 */
export function PasswordSection({
  email,
  hasPasskey,
}: {
  email: string;
  hasPasskey: boolean;
}) {
  const { m } = useI18n();
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function show(r: AuthResult) {
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setCurrent("");
    setNext("");
    setMsg({ ok: true, text: m.account.passwordChanged });
  }

  function saveWithPassword() {
    setMsg(null);
    startTransition(async () => show(await changePasswordAction({ current, next })));
  }

  function saveWithPasskey() {
    setMsg(null);
    startTransition(async () => {
      let startedAt = Date.now();
      let timeout: number | undefined;
      try {
        const { challengeId, options } = await beginPasswordWithPasskeyAction();
        startedAt = Date.now();
        timeout = options.timeout;
        const response = await startAuthentication({ optionsJSON: options });
        show(await finishPasswordWithPasskeyAction({ challengeId, response, next }));
      } catch (e) {
        const why = classifyPasskeyError(e, Date.now() - startedAt, timeout);
        setMsg({
          ok: false,
          text: why
            ? m.auth.passkeyError[why]
            : (e as Error).message || m.auth.passkeyFailed,
        });
      }
    });
  }

  const longEnough = next.length >= MIN_PASSWORD;
  const label =
    "text-xs font-medium uppercase tracking-wide text-[var(--color-muted-fg)] block mb-1";

  return (
    <section
      aria-labelledby="password-heading"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 space-y-3"
    >
      <h2 id="password-heading" className="text-sm font-semibold">
        {m.account.passwordHeading}
      </h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (current && longEnough) saveWithPassword();
        }}
      >
        {/* So that a password manager knows whose password this is. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={email}
          readOnly
          className="hidden"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="password-current" className={label}>
              {m.account.currentPassword}
            </label>
            <Input
              id="password-current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="password-next" className={label}>
              {m.account.newPassword}
            </label>
            <Input
              id="password-next"
              type="password"
              autoComplete="new-password"
              placeholder={m.auth.passwordPlaceholder}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
        </div>
        {msg ? (
          <div
            role="status"
            className={
              msg.ok
                ? "text-xs text-green-600 dark:text-green-400"
                : "text-xs p-2 rounded-md bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300"
            }
          >
            {msg.text}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || !current || !longEnough}>
            {pending ? m.admin.saving : m.admin.save}
          </Button>
          {hasPasskey ? (
            <Button
              type="button"
              variant="outline"
              onClick={saveWithPasskey}
              disabled={pending || !longEnough}
            >
              {m.account.saveWithPasskey}
            </Button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
