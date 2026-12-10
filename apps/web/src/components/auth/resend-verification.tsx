"use client";

import { messageResponseSchema } from "@icon/shared/auth";
import { useState } from "react";
import { ApiRequestError, NETWORK_MESSAGE } from "../../lib/browser-api";
import { useApi } from "../providers";
import { FormAlert, TextField } from "./fields";

/** Sends a new verification link. With no known address it asks for one. */
export function ResendVerification({ email }: { email?: string }) {
  const api = useApi();
  const [address, setAddress] = useState(email ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function resend(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const response = await api.request(
        "POST",
        "/v1/auth/verify-email/resend",
        messageResponseSchema,
        { email: address },
      );
      setResult({ tone: "success", text: response.message });
    } catch (error) {
      setResult({
        tone: "error",
        text: error instanceof ApiRequestError ? error.message : NETWORK_MESSAGE,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void resend(event)} className="flex flex-col gap-3">
      {email === undefined && (
        <TextField
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          value={address}
          onChange={(event) => {
            setAddress(event.target.value);
          }}
          required
        />
      )}
      {result && <FormAlert tone={result.tone}>{result.text}</FormAlert>}
      <button type="submit" className="btn btn-outline" disabled={busy || address.trim() === ""}>
        {busy ? "Sending…" : "Send a new link"}
      </button>
    </form>
  );
}
