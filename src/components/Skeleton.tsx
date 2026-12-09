"use client";

// src/components/Skeleton.tsx
// Shared loading skeleton. Uses `motion-safe:animate-pulse` so the pulse
// animation is disabled when the user prefers reduced motion.

interface SkeletonProps {
  className?: string;
  width?: string | number;
  height?: string | number;
}

export function Skeleton({ className = "", width, height }: SkeletonProps) {
  return (
    <div
      className={`rounded-xl bg-black/[0.06] motion-safe:animate-pulse ${className}`}
      style={{ width: width ?? undefined, height: height ?? undefined }}
    />
  );
}
