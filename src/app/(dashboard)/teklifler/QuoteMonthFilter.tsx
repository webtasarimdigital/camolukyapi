"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { MonthFilter } from "@/components/ui/MonthFilter";

export function QuoteMonthFilter({ selectedMonth }: { selectedMonth: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function handleChange(month: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (month === "all") params.delete("ay");
    else params.set("ay", month);
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/teklifler?${qs}` : "/teklifler");
    });
  }

  return (
    <div className={isPending ? "opacity-60 pointer-events-none transition" : "transition"}>
      <MonthFilter selectedMonth={selectedMonth} onChange={handleChange} />
    </div>
  );
}
