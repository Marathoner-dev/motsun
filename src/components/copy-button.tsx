"use client";

import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("");
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary w-full"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setMessage("복사했어요."),
            () => setMessage("복사하지 못했어요. 길게 눌러 직접 복사해 주세요."),
          )
        }
      >
        {label}
      </button>
      <p aria-live="polite" className="text-sm font-medium">{message}</p>
    </>
  );
}
