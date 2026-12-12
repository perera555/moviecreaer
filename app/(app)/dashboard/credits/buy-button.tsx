"use client";

import { useActionState } from "react";
import { Button } from "@/src/components/ui";
import { buyCreditsAction, type BuyState } from "./actions";

export function BuyButton({ packId, currency, disabled }: { packId: string; currency: string; disabled: boolean }) {
  const [state, run, pending] = useActionState(buyCreditsAction, {} as BuyState);
  return (
    <form action={run} className="mt-auto flex flex-col gap-1">
      <input type="hidden" name="packId" value={packId} />
      <input type="hidden" name="currency" value={currency} />
      <Button type="submit" disabled={disabled || pending}>
        {pending ? "Opening checkout…" : "Buy"}
      </Button>
      {state.message && <p className="text-xs text-danger">{state.message}</p>}
    </form>
  );
}
