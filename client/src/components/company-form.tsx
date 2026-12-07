import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { User, Plus, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ContactForm } from "@/components/contact-form";
import { LogoUploadField } from "@/components/logo-upload-field";
import { useToast } from "@/hooks/use-toast";
import { type CompanyWithContacts, type ContactWithCompanies } from "@shared/schema";
import {
  companyFormSchema,
  type CompanyFormValues,
  companyFormDefaults,
  companyFormPayload,
} from "@/lib/company-form-values";

interface Props {
  company?: CompanyWithContacts | null;
  onCreated?: (company: CompanyWithContacts) => void;
  onSaved?: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onChildActiveChange?: (active: boolean) => void;
  embedded?: boolean;
  disabled?: boolean;
  formId?: string;
}

export function CompanyForm({
  company, onCreated, onSaved, onCancel, onDirtyChange, onPendingChange,
  onChildActiveChange, embedded = false, disabled = false, formId,
}: Props) {
  const { toast } = useToast();
  const id = useId();
  const safeFormId = formId ?? `company-form-${id.replace(/:/g, "")}`;
  const isEditing = !!company;
  const baselineContactIds = useRef(company?.contacts.map((contact) => contact.id) || []);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>(baselineContactIds.current);
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [contactCreateOpen, setContactCreateOpen] = useState(false);
  const [contactCreateDirty, setContactCreateDirty] = useState(false);
  const [contactCreatePending, setContactCreatePending] = useState(false);
  const [contactChildActive, setContactChildActive] = useState(false);
  const form = useForm<CompanyFormValues>({
    resolver: zodResolver(companyFormSchema),
    defaultValues: companyFormDefaults(company),
  });

  useEffect(() => {
    form.reset(companyFormDefaults(company));
    const nextContactIds = company?.contacts.map((contact) => contact.id) || [];
    baselineContactIds.current = nextContactIds;
    setSelectedContactIds(nextContactIds);
  }, [company?.id]);

  const { data: allContacts = [] } = useQuery<ContactWithCompanies[]>({ queryKey: ["/api/contacts"] });
  const selectedContacts = allContacts.filter((contact) => selectedContactIds.includes(contact.id));
  const availableContacts = allContacts.filter((contact) => !selectedContactIds.includes(contact.id));
  const childActive = contactCreateOpen;

  const mutation = useMutation({
    mutationFn: async (values: CompanyFormValues) => {
      const payload = companyFormPayload(values, selectedContactIds);
      return isEditing
        ? apiRequest("PATCH", `/api/companies/${company!.id}`, payload)
        : apiRequest("POST", "/api/companies", payload);
    },
    onSuccess: (result) => {
      for (const key of ["/api/companies", "/api/contacts", "/api/projects", "/api/leads", "/api/proposals", "/api/documents"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast({ title: isEditing ? "Company updated" : "Company created" });
      if (isEditing) onSaved?.();
      else onCreated?.(result as CompanyWithContacts);
    },
    onError: (err: Error) => toast({
      title: "Failed to save company",
      description: err.message,
      variant: "destructive",
    }),
  });

  const onSubmit = (values: CompanyFormValues) => mutation.mutate(values);
  const submitForm = form.handleSubmit(onSubmit);
  const handleEmbeddedKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.key !== "Enter") return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.matches("[data-company-form-field]") &&
      event.currentTarget.contains(target)
    ) {
      event.preventDefault();
      void submitForm();
    }
  };

  useEffect(() => {
    onDirtyChange?.(
      form.formState.isDirty ||
      JSON.stringify(selectedContactIds) !== JSON.stringify(baselineContactIds.current) ||
      contactCreateDirty
    );
  }, [form.formState.isDirty, selectedContactIds, contactCreateDirty]);

  useEffect(() => {
    onPendingChange?.(mutation.isPending || contactCreatePending);
  }, [mutation.isPending, contactCreatePending]);

  useEffect(() => {
    onChildActiveChange?.(childActive || contactChildActive);
  }, [childActive, contactChildActive]);

  const cancelNestedContact = () => {
    if (contactCreatePending || contactChildActive) return;
    if (contactCreateDirty && !window.confirm("Discard your unsaved contact changes?")) return;
    setContactCreateOpen(false);
    setContactCreateDirty(false);
  };

  const formFields = (
    <>
      <fieldset disabled={disabled || mutation.isPending || childActive} className="space-y-4">
        <FormField control={form.control} name="name" render={({ field }) => (
          <FormItem>
            <FormLabel>Company Name *</FormLabel>
            <FormControl><Input {...field} autoFocus={!embedded} placeholder="Acme Corp" data-company-form-field data-testid="input-company-name" /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <FormField control={form.control} name="logoDataUrl" render={({ field }) => (
          <FormItem>
            <FormLabel>Company Logo</FormLabel>
            <FormControl>
              <LogoUploadField
                value={field.value}
                onChange={(next) => field.onChange(next)}
                disabled={disabled || mutation.isPending || childActive}
                label="Company logo"
                helperText="Optional PNG, JPG, or GIF up to 2 MB. Used for role logo tags such as {{client_logo}} or {{ch_logo}}."
                testIdPrefix="company-logo"
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />

        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Address</p>
          <FormField control={form.control} name="addressLine1" render={({ field }) => (
            <FormItem><FormLabel>Address Line 1</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-company-form-field data-testid="input-address1" /></FormControl><FormMessage /></FormItem>
          )} />
          <FormField control={form.control} name="addressLine2" render={({ field }) => (
            <FormItem><FormLabel>Address Line 2</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-company-form-field data-testid="input-address2" /></FormControl><FormMessage /></FormItem>
          )} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <FormField control={form.control} name="city" render={({ field }) => (
              <FormItem><FormLabel>City</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-company-form-field data-testid="input-city" /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="state" render={({ field }) => (
              <FormItem><FormLabel>State</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-company-form-field data-testid="input-state" /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="zip" render={({ field }) => (
              <FormItem><FormLabel>Zip</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-company-form-field data-testid="input-zip" /></FormControl><FormMessage /></FormItem>
            )} />
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Contact Info</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField control={form.control} name="phone" render={({ field }) => (
              <FormItem><FormLabel>Phone</FormLabel><FormControl><Input {...field} value={field.value ?? ""} type="tel" data-company-form-field data-testid="input-phone" /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem><FormLabel>Email</FormLabel><FormControl><Input {...field} value={field.value ?? ""} type="email" data-company-form-field data-testid="input-email" /></FormControl><FormMessage /></FormItem>
            )} />
          </div>
          <FormField control={form.control} name="website" render={({ field }) => (
            <FormItem><FormLabel>Website</FormLabel><FormControl><Input {...field} value={field.value ?? ""} placeholder="https://..." data-company-form-field data-testid="input-website" /></FormControl><FormMessage /></FormItem>
          )} />
        </div>

        <FormField control={form.control} name="notes" render={({ field }) => (
          <FormItem><FormLabel>Notes</FormLabel><FormControl><Textarea {...field} value={field.value ?? ""} rows={2} data-testid="input-notes" /></FormControl><FormMessage /></FormItem>
        )} />

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Linked Contacts</p>
            <Popover open={contactPickerOpen} onOpenChange={setContactPickerOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" data-testid="button-link-contact"><Plus className="w-3.5 h-3.5 mr-1" />Link Contact</Button>
              </PopoverTrigger>
              <PopoverContent className="w-60 p-0" align="end">
                <Command>
                  <CommandInput placeholder="Search contacts…" />
                  <CommandList>
                    <CommandEmpty>{allContacts.length === 0 ? "No contacts in your address book yet" : availableContacts.length === 0 ? "All contacts already linked" : "No contacts found"}</CommandEmpty>
                    <CommandGroup>{availableContacts.map((contact) => (
                      <CommandItem key={contact.id} value={contact.fullName} onSelect={() => {
                        setSelectedContactIds((previous) => [...previous, contact.id]);
                        setContactPickerOpen(false);
                      }} data-testid={`item-contact-${contact.id}`}>
                        <User className="w-3.5 h-3.5 mr-2 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">{contact.fullName}</span>
                      </CommandItem>
                    ))}</CommandGroup>
                  </CommandList>
                </Command>
                <div className="border-t p-1">
                  <button type="button" className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium hover-elevate" onClick={() => {
                    setContactPickerOpen(false);
                    setContactCreateOpen(true);
                  }} data-testid="button-create-contact-inline">
                    <Plus className="w-3.5 h-3.5 flex-shrink-0" />Create new contact
                  </button>
                </div>
              </PopoverContent>
            </Popover>
          </div>
          {selectedContacts.length ? (
            <div className="flex flex-wrap gap-1.5">{selectedContacts.map((contact) => (
              <Badge key={contact.id} variant="secondary" className="flex items-center gap-1 pr-1" data-testid={`badge-linked-contact-${contact.id}`}>
                <User className="w-3 h-3 flex-shrink-0" />
                <span>{contact.fullName}</span>
                <button type="button" aria-label={`Unlink ${contact.fullName}`} className="ml-0.5 rounded-sm opacity-70 hover:opacity-100" onClick={() => {
                  setSelectedContactIds((previous) => previous.filter((contactId) => contactId !== contact.id));
                }} data-testid={`button-unlink-contact-${contact.id}`}><X className="w-3 h-3" /></button>
              </Badge>
            ))}</div>
          ) : <p className="text-xs text-muted-foreground">No contacts linked yet</p>}
        </div>
      </fieldset>
      {!childActive && (
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          {onCancel && <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending} data-testid="button-cancel-company">Cancel</Button>}
          <Button type={embedded ? "button" : "submit"} onClick={embedded ? () => void submitForm() : undefined} disabled={disabled || mutation.isPending} data-testid="button-submit-company">
            {mutation.isPending ? "Saving…" : isEditing ? "Save Changes" : "Create Company"}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <section className={embedded ? "space-y-4" : "rounded-md border bg-card p-4 sm:p-5 space-y-4"} aria-label={isEditing ? "Edit company" : "New company"}>
      <h2 className="text-sm font-semibold">{isEditing ? company?.name : "New Company"}</h2>
      <Form {...form}>
        {embedded ? (
          <div id={safeFormId} role="form" aria-label={isEditing ? "Edit company" : "New company"} onKeyDown={handleEmbeddedKeyDown} className="space-y-4">
            {formFields}
          </div>
        ) : (
          <form id={safeFormId} onSubmit={submitForm} className="space-y-4">{formFields}</form>
        )}
      </Form>
      {contactCreateOpen && (
        <div className="border-t pt-4">
          <ContactForm
            embedded
            initialCompanyIds={company?.id ? [company.id] : []}
            onDirtyChange={setContactCreateDirty}
            onPendingChange={setContactCreatePending}
            onChildActiveChange={setContactChildActive}
            onCancel={cancelNestedContact}
            onCreated={(contact) => {
              setSelectedContactIds((previous) => previous.includes(contact.id) ? previous : [...previous, contact.id]);
              setContactCreateOpen(false);
              setContactCreateDirty(false);
              setContactCreatePending(false);
              setContactChildActive(false);
            }}
          />
        </div>
      )}
    </section>
  );
}
