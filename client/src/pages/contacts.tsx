import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Search, Users, Mail, Phone, Building2, Plus, Pencil, Trash2, User, LinkIcon, ChevronRight, ChevronDown, Unlink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { ContactForm } from "@/components/contact-form";
import { CompanyForm } from "@/components/company-form";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useProjectExitGuard } from "@/hooks/use-project-exit-guard";
import { useWorkspace } from "@/lib/workspace";
import type { ContactWithCompanies, CompanyWithContacts } from "@shared/schema";
import { joinContactName } from "@shared/contact-names";

function invalidateContactSources() {
  queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
  queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
  queryClient.invalidateQueries({ queryKey: ["/api/proposals"] });
  queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
}

function LinkCompanyPicker({ contactId, linkedCompanyIds }: { contactId: string; linkedCompanyIds: Set<string> }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const { toast } = useToast();

  const { data: allCompanies = [] } = useQuery<CompanyWithContacts[]>({
    queryKey: ["/api/companies"],
    enabled: open,
  });

  const linkMutation = useMutation({
    mutationFn: async (companyId: string) =>
      apiRequest("POST", `/api/companies/${companyId}/contacts/${contactId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      invalidateContactSources();
      toast({ title: "Company linked" });
      setOpen(false);
    },
    onError: (err: Error) => {
      toast({ title: "Failed to link company", description: err.message, variant: "destructive" });
    },
  });

  const available = allCompanies.filter((c) => !linkedCompanyIds.has(c.id));

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" data-testid={`button-link-company-${contactId}`}>
            <LinkIcon className="w-3.5 h-3.5 mr-1.5" />
            Link Company
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="start">
          <Command>
            <CommandInput
              placeholder="Search companies…"
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              <CommandEmpty>
                {allCompanies.length === 0
                  ? "No companies in address book."
                  : available.length === 0
                  ? "All companies already linked."
                  : "No companies found."}
              </CommandEmpty>
              <CommandGroup>
                {available.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.name}
                    onSelect={() => { linkMutation.mutate(c.id); setSearch(""); }}
                    disabled={linkMutation.isPending}
                    data-testid={`item-link-company-${c.id}`}
                  >
                    <Building2 className="w-3.5 h-3.5 mr-2 text-muted-foreground flex-shrink-0" />
                    <span className="truncate">{c.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
          <div className="border-t p-1">
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium hover-elevate"
              onClick={() => { setOpen(false); setCreateOpen(true); }}
              data-testid={`button-create-company-${contactId}`}
            >
              <Plus className="w-3.5 h-3.5 flex-shrink-0" />
              Create new company
            </button>
          </div>
        </PopoverContent>
      </Popover>

      {createOpen && (
        <div className="mt-3 rounded-md border bg-card p-3">
          <CompanyForm
            embedded
            onCreated={() => setCreateOpen(false)}
            onCancel={() => setCreateOpen(false)}
          />
        </div>
      )}
    </>
  );
}

function ContactCard({
  c,
  index,
  isOwner,
  onEdit,
  onDelete,
}: {
  c: ContactWithCompanies;
  index: number;
  isOwner: boolean;
  onEdit: (c: ContactWithCompanies) => void;
  onDelete: (c: ContactWithCompanies) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();

  const unlinkMutation = useMutation({
    mutationFn: async (companyId: string) =>
      apiRequest("DELETE", `/api/companies/${companyId}/contacts/${c.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      invalidateContactSources();
      toast({ title: "Company unlinked" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to unlink", description: err.message, variant: "destructive" });
    },
  });

  const linkedCompanyIds = new Set(c.companies.map((co) => co.id));
  const displayName = joinContactName(c.firstName, c.lastName) || c.fullName;

  return (
    <div className="rounded-md border bg-card" data-testid={`card-contact-${index}`}>
      <div className="p-4 flex items-start gap-4">
        <div className="flex-shrink-0 mt-0.5">
          <User className="w-4 h-4 text-muted-foreground" />
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold" data-testid={`text-contact-name-${index}`}>
              {displayName}
            </span>
            {c.title && (
              <span className="text-xs text-muted-foreground">{c.title}</span>
            )}
            {c.companies.length > 0 && (
              <Badge variant="secondary" className="text-xs">
                <Building2 className="w-3 h-3 mr-1" />
                {c.companies.length} {c.companies.length === 1 ? "company" : "companies"}
              </Badge>
            )}
          </div>

          {c.companyName && (
            <p className="text-sm text-muted-foreground" data-testid={`text-contact-company-${index}`}>
              {c.companyName}
            </p>
          )}

          <div className="flex flex-wrap gap-4 pt-0.5">
            {c.email && (
              <a
                href={`mailto:${c.email}`}
                className="flex items-center gap-1.5 text-xs text-primary"
                data-testid={`link-contact-email-${index}`}
              >
                <Mail className="w-3.5 h-3.5" />
                {c.email}
              </a>
            )}
            {c.phone && (
              <a
                href={`tel:${c.phone}`}
                className="flex items-center gap-1.5 text-xs text-primary"
                data-testid={`link-contact-phone-${index}`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span><span className="text-muted-foreground">Office / direct: </span>{c.phone}</span>
              </a>
            )}
            {c.mobilePhone && (
              <a
                href={`tel:${c.mobilePhone}`}
                className="flex items-center gap-1.5 text-xs text-primary"
                data-testid={`link-contact-mobile-phone-${index}`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span><span className="text-muted-foreground">Mobile: </span>{c.mobilePhone}</span>
              </a>
            )}
          </div>

          {c.notes && (
            <p className="text-xs text-muted-foreground line-clamp-2">{c.notes}</p>
          )}
        </div>

        <div className="flex-shrink-0 flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setExpanded(!expanded)}
            data-testid={`button-expand-contact-${index}`}
          >
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </Button>
          {isOwner && <Button
            size="icon"
            variant="ghost"
            onClick={() => onEdit(c)}
            data-testid={`button-edit-contact-${index}`}
          >
            <Pencil className="w-4 h-4" />
          </Button>}
          {isOwner && <Button
            size="icon"
            variant="ghost"
            onClick={() => onDelete(c)}
            data-testid={`button-delete-contact-${index}`}
          >
            <Trash2 className="w-4 h-4" />
          </Button>}
        </div>
      </div>

      {expanded && (
        <div className="border-t px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Linked Companies</p>
            {isOwner && <LinkCompanyPicker contactId={c.id} linkedCompanyIds={linkedCompanyIds} />}
          </div>
          {c.companies.length === 0 ? (
            <p className="text-xs text-muted-foreground py-1">No companies linked yet.</p>
          ) : (
            c.companies.map((co) => (
              <div key={co.id} className="flex items-center justify-between gap-2 py-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  <span className="text-sm font-medium truncate">{co.name}</span>
                </div>
                {isOwner && <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => unlinkMutation.mutate(co.id)}
                  disabled={unlinkMutation.isPending}
                  data-testid={`button-unlink-company-${co.id}`}
                  title="Unlink company"
                >
                  <Unlink className="w-3.5 h-3.5" />
                </Button>}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function ContactsPage() {
  const { isOwner } = useWorkspace();
  const [search, setSearch] = useState("");
  const [editingContact, setEditingContact] = useState<ContactWithCompanies | null | "new">(null);
  const [editorRevision, setEditorRevision] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorPending, setEditorPending] = useState(false);
  const [editorChildActive, setEditorChildActive] = useState(false);
  const [deletingContact, setDeletingContact] = useState<ContactWithCompanies | null>(null);
  const { toast } = useToast();
  const exitWarning = useProjectExitGuard({
    dirty: editorDirty,
    busy: editorPending,
    recordLabel: "contact",
  });

  const { data: contacts = [], isLoading } = useQuery<ContactWithCompanies[]>({
    queryKey: ["/api/contacts"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/contacts/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      invalidateContactSources();
      toast({ title: "Contact deleted" });
      setDeletingContact(null);
    },
    onError: (err: Error) => {
      toast({ title: "Failed to delete contact", description: err.message, variant: "destructive" });
    },
  });

  const q = search.toLowerCase();
  const filtered = contacts.filter((c) =>
    c.fullName.toLowerCase().includes(q) ||
    joinContactName(c.firstName, c.lastName).toLowerCase().includes(q) ||
    (c.companyName || "").toLowerCase().includes(q) ||
    (c.email || "").toLowerCase().includes(q) ||
    (c.phone || "").toLowerCase().includes(q) ||
    (c.mobilePhone || "").toLowerCase().includes(q) ||
    (c.title || "").toLowerCase().includes(q) ||
    c.companies.some((co) => co.name.toLowerCase().includes(q))
  );
  const visibleContacts = filtered.filter((c) =>
    !(editingContact && editingContact !== "new" && c.id === editingContact.id)
  );

  function openCreate() {
    requestEditor("new");
  }

  function openEdit(contact: ContactWithCompanies) {
    requestEditor(contact);
  }

  function requestEditor(target: ContactWithCompanies | null | "new") {
    if (editorPending || editorChildActive) return;
    if (editorDirty && !window.confirm("Discard your unsaved contact changes?")) return;
    setEditorDirty(false);
    setEditingContact(target);
    setEditorRevision((revision) => revision + 1);
  }

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="px-6 py-3 border-b flex items-center gap-3 flex-wrap flex-shrink-0 bg-background">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search contacts…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-contacts"
          />
        </div>
        {isOwner && <Button onClick={openCreate} disabled={editorPending || editorChildActive} data-testid="button-new-contact">
          <Plus className="w-4 h-4" />
          New Contact
        </Button>}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto">
        {exitWarning && (
          <p role="status" className="mx-4 sm:mx-6 mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground">
            {exitWarning}
          </p>
        )}
        {isOwner && editingContact && (
          <div className="px-4 sm:px-6 pt-4" key={`${editingContact === "new" ? "new-contact" : editingContact.id}-${editorRevision}`}>
            <ContactForm
              contact={editingContact === "new" ? null : editingContact}
              formId={editingContact === "new" ? "contacts-new-form" : `contacts-edit-${editingContact.id}`}
              onDirtyChange={setEditorDirty}
              onPendingChange={setEditorPending}
              onChildActiveChange={setEditorChildActive}
              onCancel={() => requestEditor(null)}
              onSaved={() => { setEditorDirty(false); setEditorPending(false); setEditorChildActive(false); setEditingContact(null); }}
              onCreated={() => { setEditorDirty(false); setEditorPending(false); setEditorChildActive(false); setEditingContact(null); }}
            />
          </div>
        )}
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-20 w-full rounded-md" />
            ))}
          </div>
        ) : visibleContacts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-6 py-16">
            <Users className="w-12 h-12 mb-4 text-muted-foreground" data-testid="icon-empty-contacts" />
            <h3 className="text-sm font-medium mb-1" data-testid="text-no-contacts-title">
              {search ? "No matching contacts" : "No contacts yet"}
            </h3>
            <p className="text-xs text-muted-foreground mb-4" data-testid="text-no-contacts-description">
              {search
                ? "Try adjusting your search"
                : "Add contacts to your address book to link them to projects"}
            </p>
            {!search && isOwner && (
              <Button size="sm" onClick={openCreate} data-testid="button-new-contact-empty">
                <Plus className="w-4 h-4 mr-2" />
                New Contact
              </Button>
            )}
          </div>
        ) : (
          <div className="p-6 space-y-3">
            {visibleContacts.map((c, i) => (
              <ContactCard
                key={c.id}
                c={c}
                index={i}
                isOwner={isOwner}
                onEdit={openEdit}
                onDelete={setDeletingContact}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer count */}
      {!isLoading && contacts.length > 0 && (
        <div className="border-t px-6 py-2 flex-shrink-0 bg-background">
          <p className="text-xs text-muted-foreground" data-testid="text-contacts-count">
            {filtered.length} of {contacts.length} contacts
          </p>
        </div>
      )}

      {isOwner && <AlertDialog open={!!deletingContact} onOpenChange={(v) => !v && setDeletingContact(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contact</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
                <strong>{deletingContact && (joinContactName(deletingContact.firstName, deletingContact.lastName) || deletingContact.fullName)}</strong>? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-contact">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingContact && deleteMutation.mutate(deletingContact.id)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete-contact"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </div>
  );
}
