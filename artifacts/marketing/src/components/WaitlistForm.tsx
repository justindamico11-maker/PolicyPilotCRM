import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { ArrowRight, CheckCircle2 } from "lucide-react";

const formSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

export function WaitlistForm() {
  const { toast } = useToast();
  const [isSubmitted, setIsSubmitted] = React.useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    // Simulate API call and store in local storage
    setTimeout(() => {
      const waitlist = JSON.parse(localStorage.getItem("policypilot-waitlist") || "[]");
      waitlist.push({ email: values.email, timestamp: new Date().toISOString() });
      localStorage.setItem("policypilot-waitlist", JSON.stringify(waitlist));
      
      setIsSubmitted(true);
      toast({
        title: "You're on the list!",
        description: "We'll be in touch when early access opens.",
      });
    }, 500);
  }

  if (isSubmitted) {
    return (
      <div className="flex items-center gap-3 p-4 bg-primary/10 border border-primary/20 rounded-lg text-primary-foreground animate-in fade-in slide-in-from-bottom-2">
        <CheckCircle2 className="w-5 h-5 text-primary" />
        <p className="text-sm font-medium">Thanks for joining! Keep an eye on your inbox.</p>
      </div>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="relative flex w-full max-w-sm items-center space-x-2">
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem className="w-full space-y-0">
              <FormControl>
                <Input 
                  placeholder="Enter your email" 
                  className="h-12 w-full bg-background border-border/50 pr-32 focus-visible:ring-primary shadow-sm" 
                  {...field} 
                />
              </FormControl>
              <FormMessage className="absolute -bottom-6 left-0 text-xs" />
            </FormItem>
          )}
        />
        <Button 
          type="submit" 
          size="sm"
          className="absolute right-1 h-10 px-4 group"
          disabled={form.formState.isSubmitting}
        >
          {form.formState.isSubmitting ? "Joining..." : "Get Access"}
          {!form.formState.isSubmitting && (
            <ArrowRight className="ml-2 w-4 h-4 transition-transform group-hover:translate-x-1" />
          )}
        </Button>
      </form>
    </Form>
  );
}
