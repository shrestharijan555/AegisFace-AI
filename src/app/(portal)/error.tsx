"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function PortalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="flex flex-row items-center gap-3">
        <AlertTriangle className="size-5 text-rose-600" />
        <CardTitle>Something went wrong</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          We encountered an unexpected error loading this section. Your data has not been
          modified.
        </p>
        <Button type="button" onClick={reset}>
          Try Again
        </Button>
      </CardContent>
    </Card>
  );
}
