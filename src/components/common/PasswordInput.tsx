import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  /**
   * Fetch a stored secret the first time the user reveals an empty field
   * (e.g. the saved password of an existing session).
   */
  loadStored?: () => Promise<string | null>;
}

export function PasswordInput({
  value,
  onChange,
  placeholder,
  className = "",
  loadStored,
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (visible) {
      setVisible(false);
      return;
    }
    if (!value && loadStored) {
      setLoading(true);
      setError(null);
      try {
        const stored = await loadStored();
        if (stored) onChange(stored);
        else setError("No saved password for this session.");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return;
      } finally {
        setLoading(false);
      }
    }
    setVisible(true);
  };

  return (
    <div>
      <div className="relative">
        <input
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-label={rest["aria-label"]}
          className={`${className} pr-9`}
        />
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={visible ? "Hide password" : "Show password"}
          title={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-nex-muted transition hover:text-nex-text"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : visible ? (
            <EyeOff className="h-4 w-4" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-nex-warning">{error}</p>}
    </div>
  );
}
