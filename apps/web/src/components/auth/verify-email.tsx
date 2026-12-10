"use client";

import { messageResponseSchema } from "@icon/shared/auth";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useHashToken } from "../../lib/hash-token";
import { useApi } from "../providers";
import { FormAlert } from "./fields";
import { ResendVerification } from "./resend-verification";

export function VerifyEmail() {
  const api = useApi();
  const linkCode = useHashToken();
  const started = useRef(false);
  const verify = useMutation({
    mutationFn: (value: string) =>
      api.request("POST", "/v1/auth/verify-email", messageResponseSchema, { token: value }),
  });

  useEffect(() => {
    // Once only: the token is single-use, and development renders effects twice.
    if (started.current || typeof linkCode !== "string") return;
    started.current = true;
    verify.mutate(linkCode);
  }, [linkCode, verify]);

  if (linkCode === undefined || (linkCode !== null && (verify.isIdle || verify.isPending))) {
    return <p className="text-neutral-700">Confirming your email address…</p>;
  }
  if (verify.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert tone="success">{verify.data.message}</FormAlert>
        <Link href="/" className="btn btn-primary">
          Continue shopping
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <FormAlert>
        {linkCode === null
          ? "This link is incomplete. Open the link from your email again, or ask for a new one."
          : "This link has expired or has already been used. Ask for a new one below."}
      </FormAlert>
      <ResendVerification />
    </div>
  );
}
