import { useEffect, useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { inputClass } from "../ui/controls.jsx";
import styles from "./DescriptionFooter.module.css";

// The fixed block appended under every product description at publish time.
export function DescriptionFooter() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ["description-footer"], queryFn: () => api.get("/api/listing-settings/description-footer") });
  const [text, setText] = useState("");

  useEffect(() => {
    if (data) setText(data.text);
  }, [data]);

  const save = useMutation({
    mutationFn: (body) => api.put("/api/listing-settings/description-footer", body),
    onSuccess: (next) => {
      queryClient.setQueryData(["description-footer"], next);
      toast.show("Sabit blok kaydedildi.");
    },
    onError: (e) => toast.error(e.message)
  });

  if (!data) return null;
  return (
    <>
      <p className={styles.muted}>
        Her listing'in açıklaması: <strong>ürüne özel açıklama</strong> (Mac'te AI ya da sen yazarsın) + bir boş satır + <strong>bu blok</strong>.
      </p>
      <textarea className={`${inputClass} ${styles.text}`} rows={16} value={text} onChange={(e) => setText(e.target.value)} aria-label="Sabit açıklama bloğu" />
      <div className={styles.actions}>
        <span className={styles.muted}>{text.length.toLocaleString("tr")} karakter{data.custom ? " · düzenlenmiş" : " · varsayılan"}</span>
        {data.custom && (
          <Button variant="ghost" icon={RotateCcw} onClick={() => window.confirm("Varsayılan metne dönülsün mü?") && save.mutate({ reset: true })}>
            Varsayılana dön
          </Button>
        )}
        <Button variant="primary" icon={Save} onClick={() => save.mutate({ text })} disabled={text === data.text || save.isPending}>
          Kaydet
        </Button>
      </div>
    </>
  );
}
