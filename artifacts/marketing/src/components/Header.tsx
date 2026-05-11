import * as React from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export function Header() {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 glass-panel border-b-0 border-b-transparent transition-all duration-300">
      <div className="container mx-auto px-4 md:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 group">
          <img src={`${basePath}/logo.svg`} alt="PolicyPilot Logo" className="w-8 h-8 group-hover:scale-105 transition-transform" />
          <span className="font-semibold text-lg tracking-tight">PolicyPilot</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/sign-in" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors hidden sm:inline-flex">
            Sign in
          </Link>
          <Button asChild size="sm" className="font-semibold">
            <Link href="/sign-up">Create account</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
