import { useRef, useState, type ChangeEvent } from "react";
import { Image as ImageIcon, Upload, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LOGO_MIME_TYPES, MAX_LOGO_BYTES, parseLogoDataUrl } from "@shared/logo";

interface LogoUploadFieldProps {
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  label?: string;
  helperText?: string;
  testIdPrefix?: string;
}

export function LogoUploadField({
  value,
  onChange,
  disabled = false,
  label = "Logo",
  helperText = "PNG, JPG, or GIF up to 2 MB. Used when a template includes a logo tag.",
  testIdPrefix = "logo",
}: LogoUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input value so selecting the same file again triggers onChange.
    event.target.value = "";
    if (!file) return;

    if (!LOGO_MIME_TYPES.includes(file.type as (typeof LOGO_MIME_TYPES)[number])) {
      setError("Choose a PNG, JPG, or GIF image (Google Docs does not support SVG or WebP).");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo image must be 2 MB or smaller.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (!result || !parseLogoDataUrl(result)) {
        setError("That file could not be read as a valid PNG, JPG, or GIF image.");
        return;
      }
      setError(null);
      onChange(result);
    };
    reader.onerror = () => {
      setError("Could not read the selected image file.");
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-2" data-testid={`${testIdPrefix}-upload-field`}>
      <div className="flex flex-wrap items-center gap-4">
        <div
          className="flex h-16 w-40 items-center justify-center overflow-hidden rounded-md border bg-white p-2"
          data-testid={`${testIdPrefix}-preview-box`}
        >
          {value ? (
            <img
              src={value}
              alt={`${label} preview`}
              className="max-h-full max-w-full object-contain"
              data-testid={`img-${testIdPrefix}-preview`}
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-neutral-400">
              <ImageIcon className="h-5 w-5" aria-hidden="true" />
              <span className="text-[10px]">No logo</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.gif,image/png,image/jpeg,image/gif"
            className="hidden"
            disabled={disabled}
            onChange={handleFileChange}
            data-testid={`input-${testIdPrefix}-file`}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            data-testid={`button-upload-${testIdPrefix}`}
          >
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            {value ? "Replace logo" : "Upload logo"}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setError(null);
                onChange(null);
              }}
              data-testid={`button-remove-${testIdPrefix}`}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Remove
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p className="text-xs text-destructive" role="alert" data-testid={`text-${testIdPrefix}-error`}>
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{helperText}</p>
    </div>
  );
}
