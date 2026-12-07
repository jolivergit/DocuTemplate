import { useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Building2, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useWorkspace } from "@/lib/workspace";
import { LogoUploadField } from "@/components/logo-upload-field";
import type { Profile } from "@shared/schema";
import { logoDataUrlSchema } from "@shared/logo";

type WorkspaceProfile = Profile & { canEditFirm?: boolean };

const firmSchema = z.object({
  name: z.string().min(1, "Firm name is required"),
  phone: z.string().optional().nullable(),
  email: z.string().email("Invalid email").optional().nullable().or(z.literal("")),
  addressLine1: z.string().optional().nullable(),
  addressLine2: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  zip: z.string().optional().nullable(),
  logoDataUrl: logoDataUrlSchema.optional(),
});

type FirmFormValues = z.infer<typeof firmSchema>;

export default function FirmProfilePage() {
  const { isOwner } = useWorkspace();
  const { toast } = useToast();

  const { data: profile, isLoading } = useQuery<WorkspaceProfile | null>({
    queryKey: ["/api/profile"],
    queryFn: async () => {
      try {
        return await apiRequest<WorkspaceProfile>("GET", "/api/profile");
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("404")) return null;
        throw e;
      }
    },
  });

  const form = useForm<FirmFormValues>({
    resolver: zodResolver(firmSchema),
    defaultValues: { name: "", phone: "", email: "", addressLine1: "", addressLine2: "", city: "", state: "", zip: "", logoDataUrl: null },
  });

  useEffect(() => {
    if (profile) {
      form.reset({
        name: profile.name ?? "",
        phone: profile.phone ?? "",
        email: profile.email ?? "",
        addressLine1: profile.addressLine1 ?? "",
        addressLine2: profile.addressLine2 ?? "",
        city: profile.city ?? "",
        state: profile.state ?? "",
        zip: profile.zip ?? "",
        logoDataUrl: profile.logoDataUrl ?? null,
      });
    }
  }, [profile, form]);

  const saveMutation = useMutation({
    mutationFn: async (values: FirmFormValues) => {
      // Merge with existing contact fields so we don't wipe them
      const merged = {
        name: values.name,
        phone: values.phone,
        email: values.email,
        addressLine1: values.addressLine1,
        addressLine2: values.addressLine2,
        city: values.city,
        state: values.state,
        zip: values.zip,
        logoDataUrl: values.logoDataUrl ?? null,
        contactName: profile?.contactName ?? null,
        contactTitle: profile?.contactTitle ?? null,
      };
      const savedProfile: WorkspaceProfile = await apiRequest<WorkspaceProfile>("PATCH", "/api/profile", merged);

      // Sync firm field values to Doc Builder
      const firmFields = [
        { name: "firm_name", value: savedProfile.name || "" },
        { name: "firm_address", value: [savedProfile.addressLine1, savedProfile.addressLine2].filter(Boolean).join(", ") },
        { name: "firm_city", value: savedProfile.city || "" },
        { name: "firm_state", value: savedProfile.state || "" },
        { name: "firm_zip", value: savedProfile.zip || "" },
        { name: "firm_phone", value: savedProfile.phone || "" },
        { name: "firm_email", value: savedProfile.email || "" },
      ];
      await Promise.all(
        firmFields.filter((f) => f.value).map((f) =>
          apiRequest("POST", "/api/field-values/upsert-by-name", f)
        )
      );
      return savedProfile;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/profile"] });
      queryClient.invalidateQueries({ queryKey: ["/api/field-values"] });
      toast({ title: "Firm info saved", description: "Synced to Doc Builder field values." });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to save", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="max-w-2xl mx-auto px-6 py-8 space-y-6">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-64 rounded-md" />
        </div>
      </div>
    );
  }

  const canEditFirm = isOwner && profile?.canEditFirm !== false;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto px-6 py-8 space-y-8">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-firm-title">Firm</h1>
          {!canEditFirm && <p className="mt-2 text-xs text-muted-foreground">Only workspace owners can change shared firm details.</p>}
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  Firm Info
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Firm Name</FormLabel>
                    <FormControl>
                      <Input disabled={!canEditFirm} placeholder="Oliver Studios" data-testid="input-firm-name" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone</FormLabel>
                    <FormControl>
                      <Input disabled={!canEditFirm} placeholder="(555) 000-0000" data-testid="input-firm-phone" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input disabled={!canEditFirm} placeholder="hello@oliverstudios.com" data-testid="input-firm-email" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="logoDataUrl" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Firm Logo</FormLabel>
                    <FormControl>
                      <LogoUploadField
                        value={field.value}
                        onChange={(next) => field.onChange(next)}
                        disabled={!canEditFirm || saveMutation.isPending}
                        label="Firm logo"
                        helperText="Optional PNG, JPG, or GIF up to 2 MB. Place {{firm_logo}} in any Google Docs template."
                        testIdPrefix="firm-logo"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">Address</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="addressLine1" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Address Line 1</FormLabel>
                    <FormControl>
                      <Input disabled={!canEditFirm} placeholder="123 Studio Lane" data-testid="input-address-line1" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="addressLine2" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Address Line 2</FormLabel>
                    <FormControl>
                      <Input disabled={!canEditFirm} placeholder="Suite 200" data-testid="input-address-line2" {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="grid grid-cols-[1fr_5rem_5rem] gap-3">
                  <FormField control={form.control} name="city" render={({ field }) => (
                    <FormItem>
                      <FormLabel>City</FormLabel>
                      <FormControl>
                        <Input disabled={!canEditFirm} placeholder="New York" data-testid="input-city" {...field} value={field.value ?? ""} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="state" render={({ field }) => (
                    <FormItem>
                      <FormLabel>State</FormLabel>
                      <FormControl>
                        <Input disabled={!canEditFirm} placeholder="NY" data-testid="input-state" {...field} value={field.value ?? ""} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="zip" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Zip</FormLabel>
                      <FormControl>
                        <Input disabled={!canEditFirm} placeholder="10001" data-testid="input-zip" {...field} value={field.value ?? ""} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-end">
              {canEditFirm && <Button type="submit" disabled={saveMutation.isPending} data-testid="button-save-firm">
                <Save className="w-4 h-4" />
                {saveMutation.isPending ? "Saving..." : "Save"}
              </Button>}
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
}
