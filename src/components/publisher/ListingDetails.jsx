import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useListingDetails } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import styles from "./DescriptionFooter.module.css";

// Materials, stock quantity and the multi-set "Style" options, the same on
// every listing.
export function ListingDetails() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = useListingDetails();
  const [materials, setMaterials] = useState("");
  const [quantity, setQuantity] = useState("");
  const [styleOptions, setStyleOptions] = useState("");

  useEffect(() => {
    if (!data) return;
    setMaterials(data.materials.join(", "));
    setQuantity(String(data.quantity));
    setStyleOptions(data.styles.join(", "));
  }, [data]);

  const save = useMutation({
    mutationFn: (body) => api.put("/api/listing-settings/details", body),
    onSuccess: (next) => {
      queryClient.setQueryData(["listing-details"], next);
      toast.show("Listing bilgileri kaydedildi.");
    },
    onError: (e) => toast.error(e.message)
  });

  if (!data) return null;
  const dirty = materials !== data.materials.join(", ") || quantity !== String(data.quantity) || styleOptions !== data.styles.join(", ");
  return (
    <>
      <p className={styles.muted}>
        Her listing'de: <strong>who made</strong> = ben yaptım, <strong>when made</strong> = siparişe göre, tür = fiziksel ürün. SKU her
        varyasyonda ürün kodu olur.
      </p>
      <Field label="Malzemeler" htmlFor="ld-materials" hint="Virgülle ayır · en fazla 13 · sadece harf, rakam, boşluk">
        <input id="ld-materials" className={inputClass} value={materials} onChange={(e) => setMaterials(e.target.value)} />
      </Field>
      <Field label="Stok adedi (her varyasyon)" htmlFor="ld-qty">
        <input
          id="ld-qty"
          className={inputClass}
          inputMode="numeric"
          style={{ maxWidth: 120 }}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ""))}
        />
      </Field>
      <Field
        label={`${data.styleLabel} seçenekleri (çoklu set ürünleri)`}
        htmlFor="ld-styles"
        hint="Virgülle ayır · Etsy'de 3. varyasyon olarak çıkar, fiyatı değiştirmez"
      >
        <input id="ld-styles" className={inputClass} value={styleOptions} onChange={(e) => setStyleOptions(e.target.value)} />
      </Field>
      <div className={styles.actions}>
        <Button variant="primary" icon={Save} disabled={!dirty || save.isPending} onClick={() => save.mutate({ materials, quantity, styles: styleOptions })}>
          Kaydet
        </Button>
      </div>
    </>
  );
}
