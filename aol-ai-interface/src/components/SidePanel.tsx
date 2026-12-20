import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SIDE_MODES } from "@/lib/api";
import { translate, type Lang } from "@/lib/i18n";
import { AreaTab } from "./AreaTab";
import { PatrolTab, type PatrolParams } from "./PatrolTab";
import { SimTab } from "./SimTab";
import { SumTab } from "./SumTab";
import type {
  AreaResponse,
  GeoPolygon,
  MetaResponse,
  PatrolBase,
  PatrolResponse,
  RegionsSummaryResponse,
  RiskResponse,
  SavedArea,
  SideMode,
  SimParams,
  SimResponse,
} from "@/types/peatfire";

interface SidePanelProps {
  lang: Lang;
  sideMode: SideMode;
  onChangeSideMode: (mode: SideMode) => void;
  meta: MetaResponse | null;
  risk: RiskResponse | null;
  regions: RegionsSummaryResponse | null;
  date: string | null;
  error: string | null;
  onOpenTown: (town: string) => void;
  onOpenCell: (cellId: string) => void;
  onToast: (msg: string) => void;
  simParams: SimParams;
  simPreset: string;
  simResult: SimResponse | null;
  simLoading: boolean;
  simError: string | null;
  onChangeSimParams: (next: SimParams, preset: string) => void;
  patrolParams: PatrolParams;
  patrolBases: PatrolBase[];
  patrolResult: PatrolResponse | null;
  patrolLoading: boolean;
  patrolError: string | null;
  onChangePatrolParams: (next: PatrolParams) => void;
  areas: SavedArea[];
  activeArea: SavedArea | null;
  areaDays: number;
  areaResult: AreaResponse | null;
  areaLoading: boolean;
  areaError: string | null;
  drawingPts: Array<[number, number]> | null;
  drawName: string;
  onChangeDrawName: (name: string) => void;
  onStartDraw: () => void;
  onUndoPoint: () => void;
  onCancelDraw: () => void;
  onFinishDraw: () => void;
  onAddArea: (name: string, geometry: GeoPolygon, source: string) => void;
  onSelectArea: (id: string) => void;
  onDeleteArea: (id: string) => void;
  onRenameArea: (id: string, name: string) => void;
  onChangeAreaDays: (days: number) => void;
  onFitArea: () => void;
}

export function SidePanel(props: SidePanelProps) {
  const { lang, sideMode, onChangeSideMode } = props;
  const t = (k: string) => translate(lang, k);

  return (
    <aside id="side" className="overflow-y-auto border-t bg-background p-3.5 lg:border-t-0 lg:border-l">
      <Tabs value={sideMode} onValueChange={(v) => onChangeSideMode(v as SideMode)} className="gap-3.5">
        <TabsList className="grid h-11 w-full grid-cols-4 md:h-9">
          {SIDE_MODES.map((m) => (
            <TabsTrigger key={m} value={m} className="text-xs">
              {t(`side.${m}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="sum" className="mt-0">
          <SumTab
            lang={lang}
            meta={props.meta}
            risk={props.risk}
            regions={props.regions}
            date={props.date}
            error={props.error}
            onOpenTown={props.onOpenTown}
            onToast={props.onToast}
          />
        </TabsContent>

        <TabsContent value="sim" className="mt-0">
          <SimTab
            lang={lang}
            date={props.date}
            params={props.simParams}
            preset={props.simPreset}
            result={props.simResult}
            loading={props.simLoading}
            error={props.simError}
            onChangeParams={props.onChangeSimParams}
            onOpenCell={props.onOpenCell}
          />
        </TabsContent>

        <TabsContent value="patrol" className="mt-0">
          <PatrolTab
            lang={lang}
            meta={props.meta}
            date={props.date}
            params={props.patrolParams}
            bases={props.patrolBases}
            result={props.patrolResult}
            loading={props.patrolLoading}
            error={props.patrolError}
            onChangeParams={props.onChangePatrolParams}
            onOpenCell={props.onOpenCell}
            onToast={props.onToast}
          />
        </TabsContent>

        <TabsContent value="area" className="mt-0">
          <AreaTab
            lang={lang}
            date={props.date}
            areas={props.areas}
            activeArea={props.activeArea}
            days={props.areaDays}
            result={props.areaResult}
            loading={props.areaLoading}
            error={props.areaError}
            drawingPts={props.drawingPts}
            drawName={props.drawName}
            onChangeDrawName={props.onChangeDrawName}
            onStartDraw={props.onStartDraw}
            onUndoPoint={props.onUndoPoint}
            onCancelDraw={props.onCancelDraw}
            onFinishDraw={props.onFinishDraw}
            onAddArea={props.onAddArea}
            onSelectArea={props.onSelectArea}
            onDeleteArea={props.onDeleteArea}
            onRenameArea={props.onRenameArea}
            onChangeDays={props.onChangeAreaDays}
            onFitArea={props.onFitArea}
            onOpenCell={props.onOpenCell}
          />
        </TabsContent>
      </Tabs>
    </aside>
  );
}
