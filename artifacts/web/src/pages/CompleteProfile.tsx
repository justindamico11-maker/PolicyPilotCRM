import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useClerk } from "@clerk/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import Logo from "@/components/Logo";
import { updateMyProfile, type UserProfile } from "@/lib/api-users";

/**
 * Gate shown to a signed-in user whose profile is missing the fields we
 * need everywhere else (first name, last name, phone). The user can't
 * dismiss it — they must fill it in or sign out.
 */
export default function CompleteProfile({
  initial,
  onComplete,
}: {
  initial: UserProfile;
  onComplete: () => void;
}) {
  const { signOut } = useClerk();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [firstName, setFirstName] = useState(initial.firstName);
  const [lastName, setLastName] = useState(initial.lastName);
  const [phoneNumber, setPhoneNumber] = useState(initial.phoneNumber);

  const save = useMutation({
    mutationFn: () =>
      updateMyProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phoneNumber: phoneNumber.trim(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      onComplete();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to save profile";
      toast({ title: msg, variant: "destructive" });
    },
  });

  const canSubmit =
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    phoneNumber.trim().length > 0 &&
    !save.isPending;

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-2 mb-5">
          <Logo size={32} />
          <span className="font-display text-base">PolicyPilot</span>
        </div>

        <h1 className="text-2xl font-semibold text-foreground mb-1">Finish your profile</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Your teammates will see this name when you leave notes, make calls, or send texts. You can update it later in Settings.
        </p>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) save.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="firstName" className="text-xs text-muted-foreground mb-1 block">
                First name
              </Label>
              <Input
                id="firstName"
                autoFocus
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jane"
              />
            </div>
            <div>
              <Label htmlFor="lastName" className="text-xs text-muted-foreground mb-1 block">
                Last name
              </Label>
              <Input
                id="lastName"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Doe"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="phoneNumber" className="text-xs text-muted-foreground mb-1 block">
              Phone number
            </Label>
            <Input
              id="phoneNumber"
              type="tel"
              autoComplete="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+1 555 000 0000"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Used for appointment reminders and click-to-call.
            </p>
          </div>

          <Button type="submit" className="w-full" disabled={!canSubmit}>
            {save.isPending ? "Saving..." : "Save and continue"}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => signOut()}
          className="block mx-auto mt-4 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
