import { Activity, Frame, LayoutDashboard, Rocket, Settings2, Shapes, Sparkles, Wand2 } from "lucide-react";

export const APP_NAME = "Poster Paneli";

export const MODE_META = {
  studio: { name: "Stüdyo", machine: "Mac", tagline: "Ürün hazırlama" },
  publisher: { name: "Yayın", machine: "Windows", tagline: "Etsy yayını" }
};

// `badge` names a number in the overview the sidebar shows next to the item.
export const NAV = {
  studio: [
    { to: "/pano", label: "Pano", icon: LayoutDashboard, hint: "Genel durum" },
    { group: "Üretim" },
    { to: "/otomasyon", label: "Otomasyon", icon: Wand2, hint: "Yükle, mockup seç, gerisini panele bırak", badge: "setup" },
    { to: "/urunler", label: "Ürünler", icon: Shapes, hint: "Üretimdekiler, Drive'dakiler, best seller, arşiv", badge: "active" },
    { to: "/remix", label: "Remix", icon: Sparkles, hint: "Arşivdeki ürünlerin yeni versiyonları", badge: "remixReady" },
    { group: "Altyapı" },
    { to: "/kutuphane", label: "Mockup Kütüphanesi", icon: Frame, hint: "PSD şablonları" },
    { to: "/sistem", label: "Sistem", icon: Activity, hint: "Bağlantılar, teşhis, güncelleme" }
  ],
  publisher: [
    { to: "/pano", label: "Pano", icon: LayoutDashboard, hint: "Genel durum" },
    { group: "Yayın" },
    { to: "/urunler", label: "Ürünler", icon: Rocket, hint: "Drive'dan gelenler ve Etsy yayını", badge: "ready" },
    { to: "/etsy", label: "Etsy Config", icon: Settings2, hint: "Bağlantı, fiyatlar, sabit görseller, yayın şekli" },
    { group: "Altyapı" },
    { to: "/sistem", label: "Sistem", icon: Activity, hint: "Bağlantılar, teşhis, güncelleme" }
  ]
};

export const navItems = (mode) => NAV[mode].filter((item) => item.to);
