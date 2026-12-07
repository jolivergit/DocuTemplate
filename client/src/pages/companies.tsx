import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Search, Building2, Plus, Pencil, Trash2, Phone, Mail, Globe,
  MapPin, Users, ChevronDown, ChevronRight, Unlink, UserPlus,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useWorkspace } from "@/lib/workspace";
import { ContactForm } from "@/components/contact-form";
import { CompanyForm } from "@/components/company-form";
import { useProjectExitGuard } from "@/hooks/use-project-exit-guard";
import {
  type CompanyWithContacts,
  type ContactWithCompanies,
} from "@shared/schema";
import { joinContactName } from "@shared/contact-names";

function invalidateContactSources() {
  queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
  queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
  queryClient.invalidateQueries({ queryKey: ["/api/proposals"] });
  queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
}

function LinkContactPicker({
  companyId,
  linkedContactIds,
}: {
  companyId: string;
  linkedContactIds: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const { toast } = useToast();

  const { data: allContacts = [] } = useQuery<ContactWithCompanies[]>({
    queryKey: ["/api/contacts"],
    enabled: open,
  });

  const linkMutation = useMutation({
    mutationFn: async (contactId: string) =>
      apiRequest("POST", `/api/companies/${companyId}/contacts/${contactId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      invalidateContactSources();
      toast({ title: "Contact linked" });
      setOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Failed to link contact", description: err.message, variant: "destructive" });
    },
  });

  const available = allContacts.filter((c) => !linkedContactIds.has(c.id));

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" data-testid={`button-link-contact-${companyId}`}>
            <UserPlus className="w-3.5 h-3.5 mr-1.5" />
            Link Contact
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search contacts…" data-testid="input-link-contact-search" />
            <CommandList>
              <CommandEmpty>
                {allContacts.length === 0 ? "No contacts in address book." : "No unlinked contacts found."}
              </CommandEmpty>
              <CommandGroup>
                {available.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={`${joinContactName(c.firstName, c.lastName) || c.fullName} ${c.email || ""} ${c.companyName || ""}`}
                    onSelect={() => linkMutation.mutate(c.id)}
                    disabled={linkMutation.isPending}
                    data-testid={`item-link-contact-${c.id}`}
                  >
                    <div className="flex flex-col min-w-0">
                       <span className="text-sm font-medium truncate">{joinContactName(c.firstName, c.lastName) || c.fullName}</span>
                      {(c.title || c.email) && (
                        <span className="text-xs text-muted-foreground truncate">
                          {[c.title, c.email].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
          {/* Rendered outside CommandList so it is never filtered out by search queries */}
          <div className="border-t p-1">
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium hover-elevate"
              onClick={() => { setOpen(false); setCreateOpen(true); }}
              data-testid={`button-create-contact-${companyId}`}
            >
              <Plus className="w-3.5 h-3.5 flex-shrink-0" />
              Create new contact
            </button>
          </div>
        </PopoverContent>
      </Popover>

      {createOpen && <div className="mt-3 rounded-md border bg-card p-3">
        <ContactForm
          embedded
          initialCompanyIds={[companyId]}
          onCreated={() => setCreateOpen(false)}
          onCancel={() => setCreateOpen(false)}
          formId={`company-${companyId}-new-contact-form`}
        />
      </div>}
    </>
  );
}

function CompanyCard({
  company,
  isOwner,
  onEdit,
  onDelete,
}: {
  company: CompanyWithContacts;
  isOwner: boolean;
  onEdit: (c: CompanyWithContacts) => void;
  onDelete: (c: CompanyWithContacts) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();

  const unlinkMutation = useMutation({
    mutationFn: async ({ companyId, contactId }: { companyId: string; contactId: string }) =>
      apiRequest("DELETE", `/api/companies/${companyId}/contacts/${contactId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      invalidateContactSources();
      toast({ title: "Contact unlinked" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to unlink contact", description: err.message, variant: "destructive" });
    },
  });

  const location = [company.city, company.state].filter(Boolean).join(", ");
  const linkedContactIds = new Set(company.contacts.map((c) => c.id));

  return (
    <div className="rounded-md border bg-card" data-testid={`card-company-${company.id}`}>
      <div className="p-4 flex items-start gap-4">
        <div className="flex-shrink-0 mt-0.5">
          {company.logoDataUrl ? (
            <div className="flex h-8 w-12 items-center justify-center overflow-hidden rounded border bg-white p-1" data-testid={`img-company-logo-${company.id}`}>
              <img src={company.logoDataUrl} alt={`${company.name} logo`} className="max-h-full max-w-full object-contain" />
            </div>
          ) : (
            <Building2 className="w-4 h-4 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold" data-testid={`text-company-name-${company.id}`}>
              {company.name}
            </span>
            {company.contacts.length > 0 && (
              <Badge variant="secondary" className="text-xs">
                <Users className="w-3 h-3 mr-1" />
                {company.contacts.length} contact{company.contacts.length !== 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          {location && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3 h-3 flex-shrink-0" />
              {location}
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-0.5">
            {company.phone && (
              <a href={`tel:${company.phone}`} className="flex items-center gap-1 text-xs text-primary" data-testid={`link-company-phone-${company.id}`}>
                <Phone className="w-3 h-3" />{company.phone}
              </a>
            )}
            {company.email && (
              <a href={`mailto:${company.email}`} className="flex items-center gap-1 text-xs text-primary" data-testid={`link-company-email-${company.id}`}>
                <Mail className="w-3 h-3" />{company.email}
              </a>
            )}
            {company.website && (
              <a href={company.website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-primary" data-testid={`link-company-website-${company.id}`}>
                <Globe className="w-3 h-3" />{company.website.replace(/^https?:\/\//, "")}
              </a>
            )}
          </div>
        </div>
        <div className="flex-shrink-0 flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setExpanded(!expanded)}
            data-testid={`button-expand-company-${company.id}`}
          >
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </Button>
          {isOwner && <Button size="icon" variant="ghost" onClick={() => onEdit(company)} data-testid={`button-edit-company-${company.id}`}>
            <Pencil className="w-4 h-4" />
          </Button>}
          {isOwner && <Button size="icon" variant="ghost" onClick={() => onDelete(company)} data-testid={`button-delete-company-${company.id}`}>
            <Trash2 className="w-4 h-4" />
          </Button>}
        </div>
      </div>

      {expanded && (
        <div className="border-t px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Linked Contacts</p>
            {isOwner && <LinkContactPicker companyId={company.id} linkedContactIds={linkedContactIds} />}
          </div>
          {company.contacts.length === 0 ? (
            <p className="text-xs text-muted-foreground py-1">No contacts linked yet.</p>
          ) : (
            company.contacts.map((contact) => (
              <div key={contact.id} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium">{joinContactName(contact.firstName, contact.lastName) || contact.fullName}</span>
                    {contact.title && <span className="text-xs text-muted-foreground">{contact.title}</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                    {contact.email && (
                      <a href={`mailto:${contact.email}`} className="text-xs text-primary" data-testid={`link-company-contact-email-${contact.id}`}>
                        {contact.email}
                      </a>
                    )}
                    {contact.phone && (
                      <a href={`tel:${contact.phone}`} className="text-xs text-primary" data-testid={`link-company-contact-office-${contact.id}`}>
                        Office / direct: {contact.phone}
                      </a>
                    )}
                    {contact.mobilePhone && (
                      <a href={`tel:${contact.mobilePhone}`} className="text-xs text-primary" data-testid={`link-company-contact-mobile-${contact.id}`}>
                        Mobile: {contact.mobilePhone}
                      </a>
                    )}
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => unlinkMutation.mutate({ companyId: company.id, contactId: contact.id })}
                  disabled={unlinkMutation.isPending}
                  data-testid={`button-unlink-contact-${contact.id}`}
                  title="Unlink contact"
                >
                  <Unlink className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function CompaniesPage() {
  const { isOwner } = useWorkspace();
  const [search, setSearch] = useState("");
  const [editingCompany, setEditingCompany] = useState<CompanyWithContacts | null | "new">(null);
  const [editorRevision, setEditorRevision] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorPending, setEditorPending] = useState(false);
  const [editorChildActive, setEditorChildActive] = useState(false);
  const [deletingCompany, setDeletingCompany] = useState<CompanyWithContacts | null>(null);
  const { toast } = useToast();
  const exitWarning = useProjectExitGuard({
    dirty: editorDirty,
    busy: editorPending,
    recordLabel: "company",
  });

  const { data: allCompanies = [], isLoading } = useQuery<CompanyWithContacts[]>({
    queryKey: ["/api/companies"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/companies/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      invalidateContactSources();
      toast({ title: "Company deleted" });
      setDeletingCompany(null);
    },
    onError: (err: Error) => {
      toast({ title: "Failed to delete company", description: err.message, variant: "destructive" });
    },
  });

  const q = search.toLowerCase();
  const filtered = allCompanies.filter((c) =>
    c.name.toLowerCase().includes(q) ||
    (c.city || "").toLowerCase().includes(q) ||
    (c.state || "").toLowerCase().includes(q) ||
    (c.email || "").toLowerCase().includes(q) ||
    (c.phone || "").toLowerCase().includes(q)
  );
  const visibleCompanies = filtered.filter((company) =>
    !(editingCompany && editingCompany !== "new" && company.id === editingCompany.id)
  );

  function openCreate() {
    requestEditor("new");
  }

  function openEdit(company: CompanyWithContacts) {
    requestEditor(company);
  }

  function requestEditor(target: CompanyWithContacts | null | "new") {
    if (editorPending || editorChildActive) return;
    if (editorDirty && !window.confirm("Discard your unsaved company changes?")) return;
    setEditorDirty(false);
    setEditingCompany(target);
    setEditorRevision((revision) => revision + 1);
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-3 border-b flex items-center gap-3 flex-wrap flex-shrink-0 bg-background">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search companies…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-companies"
          />
        </div>
        {isOwner && <Button onClick={openCreate} disabled={editorPending || editorChildActive} data-testid="button-new-company">
          <Plus className="w-4 h-4" />
          New Company
        </Button>}
      </div>

      <div className="flex-1 overflow-y-auto">
        {exitWarning && (
          <p role="status" className="mx-4 sm:mx-6 mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground">
            {exitWarning}
          </p>
        )}
        {isOwner && editingCompany && (
          <div className="px-4 sm:px-6 pt-4" key={`${editingCompany === "new" ? "new-company" : editingCompany.id}-${editorRevision}`}>
            <CompanyForm
              company={editingCompany === "new" ? null : editingCompany}
              formId={editingCompany === "new" ? "companies-new-form" : `companies-edit-${editingCompany.id}`}
              onDirtyChange={setEditorDirty}
              onPendingChange={setEditorPending}
              onChildActiveChange={setEditorChildActive}
              onCancel={() => requestEditor(null)}
              onSaved={() => {
                setEditorDirty(false);
                setEditorPending(false);
                setEditorChildActive(false);
                setEditingCompany(null);
              }}
              onCreated={() => {
                setEditorDirty(false);
                setEditorPending(false);
                setEditorChildActive(false);
                setEditingCompany(null);
              }}
            />
          </div>
        )}
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-md" />)}
          </div>
        ) : visibleCompanies.length === 0 ? (editingCompany ? null : (
          <div className="flex flex-col items-center justify-center h-full text-center px-6 py-16">
            <Building2 className="w-12 h-12 mb-4 text-muted-foreground" />
            <h3 className="text-sm font-medium mb-1" data-testid="text-no-companies-title">
              {search ? "No matching companies" : isOwner ? "No companies yet" : "No linked companies yet"}
            </h3>
            <p className="text-xs text-muted-foreground mb-4">
              {search ? "Try adjusting your search" : isOwner ? "Add companies to your address book" : "Companies appear here when linked to projects assigned to you."}
            </p>
            {!search && isOwner && (
              <Button size="sm" onClick={openCreate} data-testid="button-new-company-empty">
                <Plus className="w-4 h-4 mr-2" />
                New Company
              </Button>
            )}
          </div>
        )) : (
          <div className="p-6 space-y-3">
            {visibleCompanies.map((company) => (
              <CompanyCard
                key={company.id}
                company={company}
                isOwner={isOwner}
                onEdit={openEdit}
                onDelete={setDeletingCompany}
              />
            ))}
          </div>
        )}
      </div>

      {!isLoading && allCompanies.length > 0 && (
        <div className="border-t px-6 py-2 flex-shrink-0 bg-background">
          <p className="text-xs text-muted-foreground" data-testid="text-companies-count">
            {filtered.length} of {allCompanies.length} companies
          </p>
        </div>
      )}

      {isOwner && <AlertDialog open={!!deletingCompany} onOpenChange={(v) => !v && setDeletingCompany(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Company</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{deletingCompany?.name}</strong>? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-company">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingCompany && deleteMutation.mutate(deletingCompany.id)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete-company"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </div>
  );
}
