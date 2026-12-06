import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Sparkles, ExternalLink, Check, RotateCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { GoogleDocsPicker } from "@/components/google-docs-picker";
import { useGooglePickerDialog } from "@/hooks/use-google-picker-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { z } from "zod";
import type { ParsedTemplate, TagMapping } from "@shared/schema";
import type { GeneratedProposalDocument } from "@shared/project-documents";

type GenerateTagMapping = TagMapping & { builtinContent?: "proposal_scope" };

const formSchema = z.object({
  outputName: z.string().min(1, "Document name is required"),
});

type FormData = z.infer<typeof formSchema>;

export interface ReturnContext {
  type: "proposal";
  id: string;
}

interface GenerateDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: ParsedTemplate;
  tagMappings: GenerateTagMapping[];
  sectionOrder: string[];
  returnContext?: ReturnContext | null;
  sourceReady?: boolean;
}

export function GenerateDocumentDialog({
  open,
  onOpenChange,
  template,
  tagMappings,
  sectionOrder,
  returnContext,
  sourceReady = true,
}: GenerateDocumentDialogProps) {
  const { toast } = useToast();
  const [generatedDocUrl, setGeneratedDocUrl] = useState<string | null>(null);
  const [savedBack, setSavedBack] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [generationRecord, setGenerationRecord] = useState<GeneratedProposalDocument | null>(null);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      outputName: `${template.documentName} - Generated`,
    },
  });

  const saveBackMutation = useMutation({
    mutationFn: async (record: object) => {
      if (!returnContext) return;
      if (returnContext.type === "proposal") {
        return apiRequest("POST", `/api/proposals/${returnContext.id}/generated-documents`, record);
      }
    },
    onSuccess: () => {
      setSavedBack(true);
      setRecordError(null);
      if (returnContext?.type === "proposal") {
        void queryClient.invalidateQueries({ queryKey: ["/api/proposals", returnContext.id, "history"] });
        void queryClient.invalidateQueries({ queryKey: ["/api/proposals", returnContext.id] });
        void queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
      }
    },
    onError: (error) => setRecordError(error instanceof Error
      ? `Document created, but its version could not be recorded: ${error.message}`
      : "Document created, but its version could not be recorded. Retry the record save; the document will not be regenerated."),
  });

  const generateMutation = useMutation({
    mutationFn: async (data: FormData) => {
      if (!sourceReady) throw new Error("Project fields are unavailable. Retry loading the project fields before generating.");
      return await apiRequest<{ documentId: string; documentUrl: string; proposalRecorded?: boolean; recordError?: string; generationRecord?: GeneratedProposalDocument }>('POST', '/api/documents/generate', {
        templateId: template.documentId,
        templateName: template.documentName,
        outputName: data.outputName,
        tagMappings,
        sectionOrder,
        ...(returnContext?.type === "proposal" ? { proposalId: returnContext.id } : {}),
      });
    },
    onSuccess: (data) => {
      setGeneratedDocUrl(data.documentUrl);
      setGenerationRecord(data.generationRecord || null);
      setRecordError(data.recordError || null);
      toast({
        title: "Document generated",
        description: "Your document has been created successfully.",
      });
      if (returnContext?.type === "proposal") {
        if (data.proposalRecorded) {
          setSavedBack(true);
          void queryClient.invalidateQueries({ queryKey: ["/api/proposals", returnContext.id, "history"] });
          void queryClient.invalidateQueries({ queryKey: ["/api/proposals", returnContext.id] });
          void queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
        } else if (data.generationRecord) {
          saveBackMutation.mutate(data.generationRecord);
        } else {
          setRecordError(data.recordError || "Document created, but the server did not return a generation record to save. Keep this link and contact your workspace owner.");
        }
      }
    },
    onError: (error: Error) => {
      setGenerationError(error.message);
      toast({
        title: "Failed to generate document",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const uniqueTagCount = new Set(template.allTags.map(tag => `${tag.name}:${tag.tagType}`)).size;

  const handleSubmit = (data: FormData) => {
    setGeneratedDocUrl(null);
    setSavedBack(false);
    setGenerationError(null);
    setRecordError(null);
    setGenerationRecord(null);
    generateMutation.mutate(data);
  };

  const handleClose = () => {
    setGeneratedDocUrl(null);
    setSavedBack(false);
    setRecordError(null);
    form.reset();
    onOpenChange(false);
  };
  const pickerDialog = useGooglePickerDialog(handleClose);

  return (
    <Dialog open={open} {...pickerDialog.dialogProps} modal={false}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-lg min-w-0 max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]" data-testid="dialog-generate-document"
        {...pickerDialog.contentProps}>
        <DialogHeader>
          <DialogTitle data-testid="text-generate-title">Generate Document</DialogTitle>
          <DialogDescription data-testid="text-generate-description">
            Create a new Google Doc with your mapped content and customizations.
          </DialogDescription>
        </DialogHeader>

        {!generatedDocUrl ? (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="min-w-0 space-y-4">
              <div className="bg-muted p-4 rounded-lg space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Template:</span>
                  <span className="font-medium" data-testid="text-template-name-preview">
                    {template.documentName}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Mapped tags:</span>
                  <span className="font-medium" data-testid="text-mapped-tags-count">
                    {tagMappings.length} of {uniqueTagCount}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Sections:</span>
                  <span className="font-medium" data-testid="text-sections-count">
                    {template.sections.length}
                  </span>
                </div>
                {returnContext?.type === "proposal" && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Save URL to:</span>
                    <span className="font-medium text-xs">Proposal record</span>
                  </div>
                )}
              </div>
              {generationError && (
                <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
                  <p role="alert" className="text-sm text-destructive">{generationError}</p>
                  <GoogleDocsPicker
                    selected={{ id: template.documentId, name: template.documentName }}
                    connectOnly
                    onPickerOpenChange={pickerDialog.onPickerOpenChange}
                    onSelect={(file) => {
                      if (file.id !== template.documentId) {
                        toast({ title: "Select the original template", description: "Choose the template shown above to keep your mappings. Load a different template from Doc Builder instead.", variant: "destructive" });
                      } else {
                        toast({ title: "Template selected again", description: "Your mappings have been kept. Try generating the document again." });
                      }
                    }}
                  />
                </div>
              )}

              <FormField
                control={form.control}
                name="outputName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Document Name</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter document name..."
                        {...field}
                        data-testid="input-document-name"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex items-center justify-end gap-3 pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleClose}
                  disabled={generateMutation.isPending}
                  data-testid="button-cancel-generate"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={generateMutation.isPending || !sourceReady}
                  data-testid="button-confirm-generate"
                >
                  {generateMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Generate Document
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Form>
        ) : (
          <div className="space-y-4">
            <div className="bg-muted/30 border p-6 rounded-lg text-center">
              <Sparkles className="w-12 h-12 mx-auto mb-3 text-foreground" data-testid="icon-success" />
              <h3 className="text-lg font-semibold mb-2" data-testid="text-success-title">
                Document Generated
              </h3>
              <p className="text-sm text-muted-foreground mb-4" data-testid="text-success-description">
                Your document has been created in Google Drive.
              </p>
              {returnContext && (
                <p className="text-xs text-muted-foreground mb-4 flex items-center justify-center gap-1.5" data-testid="text-saved-back">
                  {savedBack ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Version saved to document history
                    </>
                  ) : saveBackMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Recording generated version…
                    </>
                  ) : recordError ? recordError : null}
                </p>
              )}
              {recordError && generationRecord && !savedBack && <div className="mb-4 flex items-center justify-center gap-2">
                <Button size="sm" variant="outline" disabled={saveBackMutation.isPending} onClick={() => saveBackMutation.mutate(generationRecord)}>
                  <RotateCw className="mr-1.5 h-3.5 w-3.5" />{saveBackMutation.isPending ? "Saving…" : "Retry record save"}
                </Button>
              </div>}
              <Button
                variant="default"
                size="default"
                onClick={() => window.open(generatedDocUrl, '_blank')}
                data-testid="button-open-document"
              >
                <ExternalLink className="w-4 h-4" />
                Open in Google Docs
              </Button>
            </div>

            <div className="flex items-center justify-center">
              <Button
                variant="ghost"
                onClick={handleClose}
                data-testid="button-close-success"
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
