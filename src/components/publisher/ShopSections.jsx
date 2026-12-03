import { useState } from "react";
import { Plus, Share2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { etsyApi, publisherKeys, useEtsyMutation } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { timeAgo } from "../../lib/format.js";
import { Button } from "../ui/Button.jsx";
import { inputClass } from "../ui/controls.jsx";
import styles from "./ShopSections.module.css";

export function ShopSections({ status, sections = [] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const share = useEtsyMutation(() => etsyApi.shareMeta(), { successMessage: "Bölümler Stüdyo ile paylaşıldı." });

  const create = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const { sections: next } = await etsyApi.createSection(title);
      queryClient.setQueryData(publisherKeys.options, (old) => (old ? { ...old, sections: next } : old));
      toast.show(`"${title}" bölümü oluşturuldu.`);
      setTitle("");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      {sections.length === 0 ? (
        <p className={styles.muted}>Mağazada henüz bölüm yok.</p>
      ) : (
        <ul className={styles.list}>
          {sections.map((s) => (
            <li key={s.id}>
              <span className={styles.name}>{s.name}</span>
              <span className={styles.count}>{s.activeListings} aktif listing</span>
              {status.config.defaultSectionId === s.id && <span className={styles.default}>varsayılan</span>}
            </li>
          ))}
        </ul>
      )}

      <form className={styles.create} onSubmit={create}>
        <input
          className={inputClass}
          value={title}
          maxLength={24}
          placeholder="Yeni bölüm adı (en fazla 24 karakter)"
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Yeni bölüm adı"
        />
        <Button type="submit" icon={Plus} disabled={!title.trim() || creating}>Oluştur</Button>
      </form>

      <div className={styles.share}>
        <p className={styles.muted}>
          Stüdyo (Mac) içerik editöründe bölüm seçebilsin diye sadece bölüm adları Drive'a yazılır; Mac Etsy'ye hiç bağlanmaz.
          {status.sharedMetaAt && ` Son paylaşım ${timeAgo(status.sharedMetaAt)}.`}
        </p>
        <Button icon={Share2} onClick={() => share.mutate()} disabled={share.isPending}>Stüdyo ile paylaş</Button>
      </div>
    </>
  );
}
