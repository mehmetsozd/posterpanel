import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "./Button.jsx";

export function CopyButton({ value, label = "Kopyala", toastText = "Kopyalandı.", size = "sm", variant = "subtle", icon = Copy }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const copy = async (event) => {
    event.stopPropagation();
    event.preventDefault();
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.show(toastText);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error("Panoya kopyalanamadı.");
    }
  };
  return (
    <Button
      size={size}
      variant={variant}
      icon={done ? Check : icon}
      onClick={copy}
      disabled={!value}
      aria-label={label ? undefined : "Kopyala"}
      title={label ? undefined : "Kopyala"}
    >
      {label}
    </Button>
  );
}
