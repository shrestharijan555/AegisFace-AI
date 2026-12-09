"use client";

import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReportExportActions({
  fromDate,
  toDate,
}: {
  fromDate: string;
  toDate: string;
}) {
  const qs = new URLSearchParams();
  if (fromDate) qs.set("from", fromDate);
  if (toDate) qs.set("to", toDate);
  const csvHref = `/api/exports/attendance${qs.toString() ? `?${qs.toString()}` : ""}`;

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <a href={csvHref}>
        <Button size="sm" variant="outline">
          <Download className="size-4" />
          Export CSV
        </Button>
      </a>
      <Button size="sm" variant="outline" onClick={() => window.print()}>
        <Printer className="size-4" />
        Print / Save PDF
      </Button>
    </div>
  );
}
