import * as React from "react";
import { Link } from "wouter";
import { WaitlistForm } from "./WaitlistForm";

export function Header() {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 glass-panel border-b-0 border-b-transparent transition-all duration-300">
      <div className="container mx-auto px-4 md:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 group">
          <img src="/logo.svg" alt="PolicyPilot Logo" className="w-8 h-8 group-hover:scale-105 transition-transform" />
          <span className="font-semibold text-lg tracking-tight">PolicyPilot</span>
        </Link>
        <div className="hidden md:block">
          <WaitlistForm />
        </div>
      </div>
    </header>
  );
}
