import {
  Phone,
  Flame,
  Wind,
  Route,
  Building2,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Lang } from "@/lib/i18n";

const emergencyNumbers = [
  { number: "112", name: "Darurat Terpadu", note: "Ketersediaan bergantung pada daerah." },
  { number: "110", name: "Polisi", note: "Layanan kepolisian." },
  { number: "113", name: "Pemadam Kebakaran", note: "Layanan pemadam kebakaran." },
  { number: "119", name: "Ambulans / Medis", note: "Layanan kegawatdaruratan medis." },
  { number: "115", name: "Basarnas", note: "Layanan pencarian dan pertolongan." },
];

const safetyGuides = [
  {
    icon: Flame,
    title: "Menghadapi Kebakaran",
    items: [
      "Hindari mendekati lokasi kebakaran.",
      "Segera menjauh dari area yang terancam api.",
      "Laporkan lokasi kebakaran kepada petugas.",
      "Ikuti arahan petugas pemadam dan BPBD.",
    ],
  },
  {
    icon: Wind,
    title: "Menghadapi Asap Karhutla",
    items: [
      "Kurangi aktivitas di luar ruangan ketika asap pekat.",
      "Gunakan masker yang sesuai.",
      "Tutup pintu dan jendela jika asap masuk ke rumah.",
      "Cari bantuan medis jika mengalami sesak napas.",
    ],
  },
  {
    icon: Route,
    title: "Panduan Evakuasi",
    items: [
      "Kenali jalur evakuasi di lingkungan sekitar.",
      "Ikuti arahan petugas.",
      "Utamakan anak-anak, lansia, dan orang yang membutuhkan bantuan.",
      "Jangan kembali ke area berbahaya sebelum dinyatakan aman.",
    ],
  },
];

export function EmergencyPage({ lang }: { lang: Lang }) {
  const isId = lang === "id";

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">
          {isId ? "Pusat Informasi Darurat" : "Emergency Information Center"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isId
            ? "Informasi keselamatan dan layanan darurat terkait kebakaran hutan dan lahan."
            : "Safety information and emergency services related to forest and land fires."}
        </p>
      </div>

      <Card className="border-red-500/40 bg-red-500/5">
        <CardContent className="flex items-start gap-3 p-4">
          <ShieldAlert className="mt-0.5 size-6 shrink-0 text-red-500" />
          <div>
            <h3 className="font-semibold">
              {isId ? "Jika terjadi kebakaran" : "In case of fire"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {isId
                ? "Segera menjauh dari area berbahaya dan hubungi petugas. Jangan mencoba memadamkan kebakaran besar sendiri."
                : "Move away from danger and contact emergency responders. Do not attempt to fight a large fire yourself."}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Phone className="size-5" />
            {isId ? "Nomor Telepon Darurat" : "Emergency Numbers"}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {emergencyNumbers.map((item) => (
            <div key={item.number} className="rounded-lg border bg-secondary/40 p-3">
              <p className="text-2xl font-bold tabular-nums">{item.number}</p>
              <p className="mt-1 text-sm font-semibold">
                {isId ? item.name : (
                  item.number === "112" ? "Integrated Emergency" :
                  item.number === "110" ? "Police" :
                  item.number === "113" ? "Fire Department" :
                  item.number === "119" ? "Medical Emergency" : "Search and Rescue"
                )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {isId ? item.note : "Contact the relevant emergency service."}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>

      {safetyGuides.map((guide, index) => {
        const Icon = guide.icon;
        const englishTitles = [
          "Facing a Fire",
          "Wildfire Smoke Safety",
          "Evacuation Guide",
        ];

        const englishItems = [
          [
            "Avoid approaching the fire.",
            "Move away from areas threatened by fire.",
            "Report the fire location to responders.",
            "Follow instructions from firefighters and disaster agencies.",
          ],
          [
            "Limit outdoor activities when smoke is heavy.",
            "Use an appropriate mask.",
            "Close doors and windows if smoke enters your home.",
            "Seek medical help if you experience breathing difficulties.",
          ],
          [
            "Know the evacuation routes in your area.",
            "Follow instructions from emergency responders.",
            "Prioritize children, older people, and those needing assistance.",
            "Do not return until authorities declare the area safe.",
          ],
        ];

        return (
          <Card key={guide.title}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Icon className="size-5 text-primary" />
                {isId ? guide.title : englishTitles[index]}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                {(isId ? guide.items : englishItems[index]).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}

      
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-5" />
            {isId ? "Sumber Informasi Resmi" : "Official Information Sources"}
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-3 text-sm">
          <a
            href="https://www.komdigi.go.id/layanan"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg border p-3 transition-colors hover:bg-secondary/60"
          >
            <p className="font-semibold">Komdigi — Layanan Darurat 112 ↗</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isId
                ? "Informasi layanan panggilan darurat 112."
                : "Information about the 112 emergency call service."}
            </p>
          </a>

          <a
            href="https://www.bmkg.go.id/"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg border p-3 transition-colors hover:bg-secondary/60"
          >
            <p className="font-semibold">BMKG ↗</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isId
                ? "Informasi cuaca dan kondisi atmosfer."
                : "Weather and atmospheric information."}
            </p>
          </a>

          <a
            href="https://www.bnpb.go.id/"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg border p-3 transition-colors hover:bg-secondary/60"
          >
            <p className="font-semibold">BNPB ↗</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isId
                ? "Informasi penanggulangan bencana."
                : "Disaster management information."}
            </p>
          </a>

          <a
            href="https://bpbd.jakarta.go.id/"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg border p-3 transition-colors hover:bg-secondary/60"
          >
            <p className="font-semibold">BPBD DKI Jakarta ↗</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isId
                ? "Informasi kebencanaan wilayah Jakarta."
                : "Disaster information for Jakarta."}
            </p>
          </a>

          <p className="text-xs text-muted-foreground">
            {isId
              ? "Ketersediaan layanan darurat dan nomor kontak dapat berbeda di setiap daerah. Periksa informasi melalui instansi setempat."
              : "Emergency service availability and contact numbers may vary by region. Check with local authorities."}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
