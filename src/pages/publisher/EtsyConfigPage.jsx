import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { FileImage, Plug, Rocket, SlidersHorizontal, Tags } from "lucide-react";
import { useEtsyOptions, useEtsyStatus } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { Card, Empty, Page, PageHead, Tabs } from "../../components/kit.jsx";
import { StepCard } from "../../components/publisher/StepCard.jsx";
import { EgressCheck } from "../../components/publisher/EgressCheck.jsx";
import { AppCredentials, ConnectShop } from "../../components/publisher/ConnectionSteps.jsx";
import { ShopDefaults } from "../../components/publisher/ShopDefaults.jsx";
import { ShopSections } from "../../components/publisher/ShopSections.jsx";
import { PricingEditor } from "../../components/publisher/PricingEditor.jsx";
import { StaticImages } from "../../components/publisher/StaticImages.jsx";
import { DescriptionFooter } from "../../components/publisher/DescriptionFooter.jsx";
import { ListingDetails } from "../../components/publisher/ListingDetails.jsx";
import { PublishSettings } from "../../components/publisher/PublishSettings.jsx";

const TABS = [
  { value: "baglanti", label: "Bağlantı", icon: Plug },
  { value: "varsayilan", label: "Listing varsayılanları", icon: SlidersHorizontal },
  { value: "fiyat", label: "Fiyatlar", icon: Tags },
  { value: "icerik", label: "Görseller ve açıklama", icon: FileImage },
  { value: "yayin", label: "Yayın", icon: Rocket }
];

// Everything about how this shop's listings are created, in one place:
// connection, shop defaults, variation prices, fixed images/description and
// the publish mode.
export function EtsyConfigPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get("sekme")) ? params.get("sekme") : "baglanti";
  const { data: status, error } = useEtsyStatus();
  const connected = Boolean(status?.connected && status?.shop);
  const options = useEtsyOptions(connected);

  useEffect(() => {
    if (params.get("etsy") === "connected") {
      toast.show("Etsy mağazası bağlandı.");
      setParams({}, { replace: true });
    }
  }, [params, setParams, toast]);

  const stepState = (done, unlocked) => (done ? "done" : unlocked ? "current" : "locked");
  const needsShop = (
    <Empty icon={Plug} title="Önce mağazayı bağla">
      Bu bölüm Etsy mağazası bağlandıktan sonra açılır (Bağlantı sekmesi).
    </Empty>
  );

  return (
    <Page>
      <PageHead
        title="Etsy Config"
        sub={connected ? `${status.shop.shopName} mağazası bağlı. Buradaki ayarlar bu makineden oluşturulan her listing'e uygulanır.` : "Mağaza bağlantısı ve her listing'e uygulanan ayarlar."}
      />
      <div className="k-toolbar">
        <Tabs label="Etsy Config bölümleri" value={tab} onChange={(value) => setParams(value === "baglanti" ? {} : { sekme: value })} options={TABS} />
      </div>

      {error ? (
        <Empty icon={Plug} title="Etsy durumu okunamadı">{error.message}</Empty>
      ) : !status ? (
        <p className="k-muted">Yükleniyor…</p>
      ) : (
        <>
          {tab === "baglanti" && (
            <div className="k-stack" style={{ maxWidth: 920 }}>
              <EgressCheck />
              <StepCard number={1} title="Etsy uygulaması" state={stepState(status.app.configured, true)} summary={status.app.configured ? `Keystring ${status.app.keystring}` : null}>
                <AppCredentials status={status} />
              </StepCard>
              <StepCard number={2} title="Mağazayı bağla" state={stepState(connected, status.app.configured)} summary={connected ? status.shop.shopName : null}>
                <ConnectShop status={status} />
              </StepCard>
            </div>
          )}

          {tab === "varsayilan" &&
            (connected ? (
              <div className="k-stack" style={{ maxWidth: 920 }}>
                <StepCard
                  number={3}
                  title="Kargo, iade, hazırlık, kategori"
                  state={stepState(status.issues.length === 0, true)}
                  summary={status.issues.length ? status.issues[0] : "Hepsi seçili"}
                >
                  <ShopDefaults status={status} options={options.data} loading={options.isLoading} error={options.error} />
                </StepCard>
                <StepCard number={4} title="Mağaza bölümleri" state={stepState(Boolean(status.sharedMetaAt), true)} summary={options.data ? `${options.data.sections.length} bölüm` : null}>
                  <ShopSections status={status} sections={options.data?.sections} />
                </StepCard>
                <Card title="Malzeme ve stok">
                  <ListingDetails />
                </Card>
              </div>
            ) : (
              needsShop
            ))}

          {tab === "fiyat" && (
            <Card title="Varyasyon fiyatları">
              <PricingEditor />
            </Card>
          )}

          {tab === "icerik" && (
            <div className="k-stack">
              <Card title="Sabit görseller">
                <StaticImages />
              </Card>
              <Card title="Açıklama sabit bloğu">
                <DescriptionFooter />
              </Card>
            </div>
          )}

          {tab === "yayin" && (
            <div style={{ maxWidth: 920 }}>
              <Card title="Yayın şekli ve otomatik yayın">
                <PublishSettings />
              </Card>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
