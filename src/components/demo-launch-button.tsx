"use client";

import { startDemoFormAction } from "@/app/demo/actions";
import { Button } from "@/components/ui/Button";

interface DemoLaunchButtonProps {
  className?: string;
}

export function DemoLaunchButton({ className }: DemoLaunchButtonProps) {
  return (
    <form action={startDemoFormAction}>
      <Button variant="primary" type="submit" className={className}>
        Try Live Demo
      </Button>
    </form>
  );
}
