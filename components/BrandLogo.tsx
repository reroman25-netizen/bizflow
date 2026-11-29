import React from "react";
import { TiyinLogo } from "@/components/ui/TiyinLogo";

interface BrandLogoProps {
  inverted?: boolean;
  size?: "sm" | "md";
}

export function BrandLogo({ inverted = false, size = "md" }: BrandLogoProps) {
  return (
    <TiyinLogo
      variant="full"
      theme={inverted ? "dark" : "light"}
      size={size}
      className="select-none"
    />
  );
}
