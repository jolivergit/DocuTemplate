import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, Plus, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { CompanyForm } from "@/components/company-form";
import { useToast } from "@/hooks/use-toast";
import { type ContactWithCompanies, type CompanyWithContacts } from "@shared/schema";
import { joinContactName } from "@shared/contact-names";
import { z } from "zod";

const formSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  title: z.string(),
  phone: z.string(),
  mobilePhone: z.string(),
  email: z.string().email("Enter a valid email address").or(z.literal("")),
  notes: z.string(),
});

type FormValues = z.infer<typeof formSchema>;
interface Props {
  contact?: ContactWithCompanies | null;
  initialCompanyIds?: string[];
  onCreated?: (contact: ContactWithCompanies) => void;
  onSaved?: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onChildActiveChange?: (active: boolean) => void;
  embedded?: boolean;
  disabled?: boolean;
  formId?: string;
}

export function ContactForm({
  contact, initialCompanyIds, onCreated, onSaved, onCancel, onDirtyChange,
  onPendingChange, onChildActiveChange, embedded = false, disabled = false, formId,
}: Props) {
  const { toast } = useToast();
  const id = useId();
  const safeFormId = formId ?? `contact-form-${id.replace(/:/g, "")}`;
  const isEditing = !!contact;
  const initialCompanyIdsKey = initialCompanyIds?.join("\u0000") ?? "";
  const normalizedInitialCompanyIds = useMemo(
    () => initialCompanyIdsKey ? initialCompanyIdsKey.split("\u0000") : [],
    [initialCompanyIdsKey],
  );
  const initialLinks = contact?.companies.map((c) => c.id) || normalizedInitialCompanyIds;
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>(initialLinks);
  const [companyPickerOpen, setCompanyPickerOpen] = useState(false);
  const [companyCreateOpen, setCompanyCreateOpen] = useState(false);
  const [companyCreateDirty, setCompanyCreateDirty] = useState(false);
  const [companyCreatePending, setCompanyCreatePending] = useState(false);
  const [companyChildActive, setCompanyChildActive] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      firstName: contact?.firstName || "",
      lastName: contact?.lastName || "",
      title: contact?.title || "",
      phone: contact?.phone || "",
      mobilePhone: contact?.mobilePhone || "",
      email: contact?.email || "",
      notes: contact?.notes || "",
    },
  });

  useEffect(() => {
    form.reset({
      firstName: contact?.firstName || "",
      lastName: contact?.lastName || "",
      title: contact?.title || "",
      phone: contact?.phone || "",
      mobilePhone: contact?.mobilePhone || "",
      email: contact?.email || "",
      notes: contact?.notes || "",
    });
    setSelectedCompanyIds(contact?.companies.map((c) => c.id) || normalizedInitialCompanyIds);
  }, [contact?.id, initialCompanyIdsKey]);

  useEffect(() => {
    onDirtyChange?.(
      form.formState.isDirty ||
      JSON.stringify(selectedCompanyIds) !== JSON.stringify(initialLinks) ||
      companyCreateDirty
    );
  }, [form.formState.isDirty, selectedCompanyIds, companyCreateDirty]);

  const { data: allCompanies = [] } = useQuery<CompanyWithContacts[]>({ queryKey: ["/api/companies"] });
  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const firstName = values.firstName.trim();
      const lastName = values.lastName.trim();
      const structuredName = joinContactName(firstName, lastName);
      const payload = {
        firstName: firstName || null,
        lastName: lastName || null,
        // Preserve an unstructured legacy name on unrelated updates. Never infer its parts.
        ...(!structuredName && isEditing && !contact?.firstName && !contact?.lastName ? { fullName: contact.fullName } : { fullName: structuredName }),
        title: values.title || null,
        phone: values.phone || null,
        mobilePhone: values.mobilePhone || null,
        email: values.email || null,
        notes: values.notes || null,
        companyIds: selectedCompanyIds,
      };
      return isEditing
        ? apiRequest("PATCH", `/api/contacts/${contact!.id}`, payload)
        : apiRequest("POST", "/api/contacts", payload);
    },
    onSuccess: (result) => {
      for (const key of ["/api/contacts", "/api/companies", "/api/projects", "/api/leads", "/api/proposals", "/api/documents"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast({ title: isEditing ? "Contact updated" : "Contact created" });
      if (isEditing) onSaved?.();
      else {
        form.reset();
        setSelectedCompanyIds([]);
        onCreated?.(result as ContactWithCompanies);
      }
    },
    onError: (err: Error) => toast({
      title: isEditing ? "Failed to update contact" : "Failed to create contact",
      description: err.message,
      variant: "destructive",
    }),
  });
  const onSubmit = (values: FormValues) => {
    const hasStructuredName = !!(values.firstName.trim() || values.lastName.trim());
    const mayPreserveLegacyName = isEditing && !contact?.firstName && !contact?.lastName;
    if (!hasStructuredName && !mayPreserveLegacyName) {
      form.setError("firstName", { type: "manual", message: "Enter a first or last name" });
      return;
    }
    mutation.mutate(values);
  };
  const submitForm = form.handleSubmit(onSubmit);
  const handleEmbeddedKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.key !== "Enter") return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.matches("[data-contact-form-field]") &&
      event.currentTarget.contains(target)
    ) {
      event.preventDefault();
      void submitForm();
    }
  };
  useEffect(() => {
    onPendingChange?.(mutation.isPending || companyCreatePending);
  }, [mutation.isPending, companyCreatePending]);
  useEffect(() => {
    onChildActiveChange?.(companyCreateOpen || companyChildActive);
  }, [companyCreateOpen, companyChildActive]);
  const selectedCompanies = allCompanies.filter((c) => selectedCompanyIds.includes(c.id));
  const availableCompanies = allCompanies.filter((c) => !selectedCompanyIds.includes(c.id));
  const cancelNestedCompany = () => {
    if (companyCreatePending || companyChildActive) return;
    if (companyCreateDirty && !window.confirm("Discard your unsaved company changes?")) return;
    setCompanyCreateOpen(false);
    setCompanyCreateDirty(false);
  };

  const formFields = (
    <>
      <fieldset disabled={disabled || mutation.isPending || companyCreateOpen} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField control={form.control} name="firstName" render={({ field }) => (
            <FormItem><FormLabel>First name</FormLabel><FormControl><Input {...field} autoFocus={!embedded} placeholder="Jane" data-contact-form-field data-testid="input-contact-first-name" /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="lastName" render={({ field }) => (
            <FormItem><FormLabel>Last name</FormLabel><FormControl><Input {...field} placeholder="Smith" data-contact-form-field data-testid="input-contact-last-name" /></FormControl><FormMessage /></FormItem>
          )} />
        </div>
        <FormField control={form.control} name="title" render={({ field }) => (
          <FormItem><FormLabel>Title</FormLabel><FormControl><Input {...field} placeholder="Project Manager" data-contact-form-field data-testid="input-contact-title" /></FormControl></FormItem>
        )} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField control={form.control} name="phone" render={({ field }) => (
            <FormItem><FormLabel>Office / direct</FormLabel><FormControl><Input {...field} type="tel" placeholder="(555) 123-4567" data-contact-form-field data-testid="input-contact-phone" /></FormControl></FormItem>
          )} />
          <FormField control={form.control} name="mobilePhone" render={({ field }) => (
            <FormItem><FormLabel>Mobile</FormLabel><FormControl><Input {...field} type="tel" placeholder="(555) 987-6543" data-contact-form-field data-testid="input-contact-mobile-phone" /></FormControl></FormItem>
          )} />
        </div>
        <FormField control={form.control} name="email" render={({ field }) => (
          <FormItem><FormLabel>Email</FormLabel><FormControl><Input {...field} type="email" placeholder="jane@studio.com" data-contact-form-field data-testid="input-contact-email" /></FormControl><FormMessage /></FormItem>
        )} />
        <FormField control={form.control} name="notes" render={({ field }) => (
          <FormItem><FormLabel>Notes</FormLabel><FormControl><Textarea {...field} rows={2} placeholder="Any additional notes..." data-testid="input-contact-notes" /></FormControl></FormItem>
        )} />
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Linked Companies</p>
            <Popover open={companyPickerOpen} onOpenChange={setCompanyPickerOpen}>
              <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" data-testid="button-link-company"><Plus className="w-3.5 h-3.5 mr-1" />Link Company</Button></PopoverTrigger>
              <PopoverContent className="w-60 p-0" align="end">
                <Command><CommandInput placeholder="Search companies…" /><CommandList>
                  <CommandEmpty>{allCompanies.length === 0 ? "No companies in your address book yet" : availableCompanies.length === 0 ? "All companies already linked" : "No companies found"}</CommandEmpty>
                  <CommandGroup>{availableCompanies.map((c) => (
                    <CommandItem key={c.id} value={c.name} onSelect={() => { setSelectedCompanyIds((prev) => [...prev, c.id]); setCompanyPickerOpen(false); }}>
                      <Building2 className="w-3.5 h-3.5 mr-2 text-muted-foreground flex-shrink-0" /><span className="truncate">{c.name}</span>
                    </CommandItem>
                  ))}</CommandGroup>
                </CommandList></Command>
                <div className="border-t p-1"><button type="button" className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium hover-elevate" onClick={() => { setCompanyPickerOpen(false); setCompanyCreateOpen(true); }}>
                  <Plus className="w-3.5 h-3.5" />Create new company
                </button></div>
              </PopoverContent>
            </Popover>
          </div>
          {selectedCompanies.length ? <div className="flex flex-wrap gap-1.5">{selectedCompanies.map((c) => (
            <Badge key={c.id} variant="secondary" className="flex items-center gap-1 pr-1"><Building2 className="w-3 h-3" /><span>{c.name}</span>
              <button type="button" aria-label={`Unlink ${c.name}`} className="ml-0.5 rounded-sm opacity-70 hover:opacity-100" onClick={() => setSelectedCompanyIds((prev) => prev.filter((id) => id !== c.id))}><X className="w-3 h-3" /></button>
            </Badge>
          ))}</div> : <p className="text-xs text-muted-foreground">No companies linked yet</p>}
        </div>
      </fieldset>
      {!companyCreateOpen && <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending} data-testid="button-cancel-contact">Cancel</Button>}
        <Button type={embedded ? "button" : "submit"} onClick={embedded ? () => void submitForm() : undefined} disabled={disabled || mutation.isPending || companyCreateOpen} data-testid="button-submit-contact">{mutation.isPending ? "Saving…" : isEditing ? "Save Changes" : "Create Contact"}</Button>
      </div>}
    </>
  );

  return (
    <section className={embedded ? "space-y-4" : "rounded-md border bg-card p-4 sm:p-5 space-y-4"} aria-label={isEditing ? "Edit contact" : "New contact"}>
      <h2 className="text-sm font-semibold">{isEditing ? joinContactName(contact?.firstName, contact?.lastName) || contact?.fullName : "New contact"}</h2>
      <Form {...form}>
        {embedded ? (
          <div id={safeFormId} role="form" aria-label={isEditing ? "Edit contact" : "New contact"} onKeyDown={handleEmbeddedKeyDown} className="space-y-4">
            {formFields}
          </div>
        ) : (
          <form id={safeFormId} onSubmit={submitForm} className="space-y-4">
            {formFields}
          </form>
        )}
      </Form>
      {companyCreateOpen && (
        <div className="border-t pt-4">
          <CompanyForm
            embedded
            onDirtyChange={setCompanyCreateDirty}
            onPendingChange={setCompanyCreatePending}
            onChildActiveChange={setCompanyChildActive}
            onCancel={cancelNestedCompany}
            onCreated={(createdCompany) => {
              setSelectedCompanyIds((previous) => previous.includes(createdCompany.id) ? previous : [...previous, createdCompany.id]);
              setCompanyCreateOpen(false);
              setCompanyCreateDirty(false);
              setCompanyCreatePending(false);
              setCompanyChildActive(false);
            }}
          />
        </div>
      )}
    </section>
  );
}
