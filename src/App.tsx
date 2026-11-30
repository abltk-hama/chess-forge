import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import {
  cost,
  definitionCost,
  directionCostBreakdown,
  evolvedDefinition,
  errors,
  growthCost,
  growthStages,
  MAX_DEFINITIONS,
  normalize,
  RESERVED_SYMBOLS,
  transformedDefinition,
  transformationLimit,
  summonLimit,
  summoningAbilityCost,
  summonedDefinition,
  jumpLimit,
  commandCost,
  prepareDefinitionForEditing,
} from "./domain/cost";
import {
  createMatch,
  inspectRange,
  legal,
  pieceText,
  play,
  placeSummon,
  placeRebirth,
  placeContract,
  placeCommandPlan,
} from "./domain/game";
import { chooseSummonPlacement } from "./domain/ai";
import { exchangeValue, recoveryPosition } from "./domain/positionHistory";
import type { MovePreview } from "./domain/movePreview";
import {
  boardDraftErrors,
  boardDraftFromSetup,
  boardDraftWarnings,
  createMatchFromDraft,
  emptyBoardDraft,
  type BoardDraft,
  type DraftPiece,
} from "./domain/boardEditor";
import {
  crownCount as countCrowns,
  formationErrors,
  formationFromSetup,
  formationMode,
  KING_SLOT,
  slotLimit,
} from "./domain/formation";
import {
  directions,
  emptySetup,
  idx,
  other,
  type Definition,
  type EvolutionCondition,
  type AIDifficulty,
  type Color,
  type Command,
  type CrownType,
  type GameMode,
  type FormationMode,
  type GrowthUnlock,
  type Match,
  type Move,
  type PositionHistoryEntry,
  type Pos,
  type Preset,
  type Range,
  type Role,
  type SaveData,
  type Setup,
  type SimulationResult,
  type SuspendedMatchData,
  type Usage,
  type Vec,
} from "./domain/types";
import {
  clearMatch,
  download,
  load,
  loadMatch,
  parse,
  save,
  saveMatch,
  loadPositions,
  savePositions,
  type SavedPositions,
  loadSimulationResults,
  saveSimulationResult,
  deleteSimulationResult,
} from "./infrastructure/storage";
import {
  chooseAutoImportFile,
  clearAutoImportHandle,
  getAutoImportHandle,
  readAutoImportFile,
  supportsAutoImport,
  type AutoImportHandle,
} from "./infrastructure/autoImport";
type Page = "home" | "editor" | "setup" | "game" | "simulation";
type PlacementMode = "formation" | "editor";
const crownDescriptions: Record<CrownType, { name: string; resource: string; earn: string; low: string; high: string; victory: string }> = {
  domination: { name: "制圧の王冠", resource: "支持力", earn: "味方が捕獲すると+3、前方向へ移動すると+1（両方なら+4）", low: "-2 配置換え：隣接する味方1体を王冠から3マス以内へ配置", high: "-5 位置交換：3マス以内の味方と王冠を交換", victory: "30以上で敵Royalへチェックすると勝利" },
  guardian: { name: "守護の王冠", resource: "結束力", earn: "チェック解除+5、攻撃圏から味方を救出+2、隣接味方ありで+1（1手番最大5）", low: "-2 招集：3マス以内の味方1体を王冠の隣へ配置", high: "-5 庇護：2マス以内の味方1体を次の相手手番中、捕獲不可にする", victory: "30以上で受けたチェックを解除すると勝利" },
  prosperity: { name: "繁栄の王冠", resource: "繁栄力", earn: "味方の成長・変身+4、召喚・契約配置+3、初回敵陣侵入+2", low: "-2 進軍：2マス以内の味方1体を前方へ1マス移動", high: "-5 大進軍：3マス以内の味方1～3体を前方へ1マス移動", victory: "30以上かつ非Royalの味方3体が敵陣半分にいると勝利" },
};
function CrownGuide({ type, power, sealed = false }: { type: CrownType; power?: number; sealed?: boolean }) {
  const guide = crownDescriptions[type];
  return <div className="crown-guide"><strong>{guide.name}{power === undefined ? "（料金25に含む）" : `・${guide.resource} ${power} / 勝利条件30`}</strong><p>上げ方：{guide.earn}</p><p className={power !== undefined && power >= 2 && !sealed ? "available" : ""}>{guide.low}{power !== undefined ? power >= 2 && !sealed ? "（使用可能）" : "（使用不可）" : ""}</p><p className={power !== undefined && power >= 5 && !sealed ? "available" : ""}>{guide.high}{power !== undefined ? power >= 5 && !sealed ? "（使用可能）" : "（使用不可）" : ""}</p><p>特殊勝利：{guide.victory}</p>{sealed && <p>封印中：王冠能力・特殊勝利停止中</p>}</div>;
}
function CommandEditor({ value, onChange, label = "指揮" }: { value?: Command; onChange: (value?: Command) => void; label?: string }) {
  const setKind = (kind: string) => onChange(kind === "burn" ? { kind, delay: 2, range: 2 } : kind === "plan" ? { kind, delay: 2, range: 1, area: "small" } : kind === "exile" ? { kind, delay: 2, minDistance: 3 } : kind === "disrupt" ? { kind, delay: 2, range: 2 } : undefined);
  return <fieldset className="pattern-card"><legend>{label}</legend><label>種類<select aria-label={`${label}の種類`} value={value?.kind ?? "none"} onChange={(event) => setKind(event.target.value)}><option value="none">なし</option><option value="burn">炎上</option><option value="plan">計画行動</option><option value="exile">追放</option><option value="disrupt">撹乱</option></select></label>{value && <><label>発動時期<select aria-label={`${label}の発動時期`} value={value.delay} onChange={(event) => onChange({ ...value, delay: Number(event.target.value) as 1 | 2 })}><option value="2">2手後</option><option value="1">1手後 (+2)</option></select></label>{value.kind === "burn" || value.kind === "disrupt" ? <label>指定距離<select value={value.range} onChange={(event) => onChange({ ...value, range: Number(event.target.value) as 2 | 3 })}><option value="2">2マス</option><option value="3">3マス (+1)</option></select></label> : value.kind === "plan" ? <><label>対象距離<select value={value.range} onChange={(event) => onChange({ ...value, range: Number(event.target.value) as 1 | 2 })}><option value="1">1マス</option><option value="2">2マス (+1)</option></select></label><label>配置範囲<select value={value.area} onChange={(event) => onChange({ ...value, area: event.target.value as "small" | "large" })}><option value="small">上下左右1マス</option><option value="large">上下左右2マス＋斜め1マス (+4)</option></select></label></> : <label>対象条件<select value={value.minDistance} onChange={(event) => onChange({ ...value, minDistance: Number(event.target.value) as 2 | 3 })}><option value="3">方向移動3マス以上</option><option value="2">方向移動2マス以上 (+2)</option></select></label>}<p>指揮料金：{commandCost(value)}点。通常行動の代わりに予約し、発動者ごとに1件まで保持します。</p></>}</fieldset>;
}
const blank = (): Definition => ({
  id: crypto.randomUUID(),
  name: "",
  symbol: "",
  isCrown: false,
  patterns: [
    {
      kind: "direction",
      vectors: [],
      range: 1,
      usage: "both",
      phase: 1,
      jumpAllies: 0,
      jumpEnemies: 0,
    },
  ],
});
const editable = prepareDefinitionForEditing;
const usesLegacyJump = (definition: Definition) =>
  definition.patterns.some(
    (pattern) =>
      pattern.kind === "direction" &&
      pattern.canJump === true &&
      pattern.jumpAllies === undefined &&
      pattern.jumpEnemies === undefined,
  );
const dirNames = ["前", "前右", "右", "後右", "後", "後左", "左", "前左"];
const chainDirectionIndexes = [0, 2, 4, 6] as const;
const knightVectors: Vec[] = [
  { dx: 1, dy: 2 },
  { dx: 2, dy: 1 },
  { dx: 2, dy: -1 },
  { dx: 1, dy: -2 },
  { dx: -1, dy: -2 },
  { dx: -2, dy: -1 },
  { dx: -2, dy: 1 },
  { dx: -1, dy: 2 },
];
function GrowthConditionFields({
  condition,
  onChange,
}: {
  condition: EvolutionCondition;
  onChange: (condition: EvolutionCondition) => void;
}) {
  if (condition.kind === "captures")
    return (
      <>
        <label>
          対象
          <select
            aria-label="捕獲条件の対象"
            value={condition.subject}
            onChange={(event) => {
              const subject = event.target.value as "self" | "allies";
              onChange({
                ...condition,
                subject,
                threshold: subject === "self" ? 1 : 2,
              });
            }}
          >
            <option value="self">この駒</option>
            <option value="allies">自陣営</option>
          </select>
        </label>
        <ThresholdSelect
          label="必要捕獲数"
          value={condition.threshold}
          values={condition.subject === "self" ? [1, 2, 3] : [2, 4, 6, 8]}
          onChange={(threshold) => onChange({ ...condition, threshold })}
        />
      </>
    );
  if (condition.kind === "losses")
    return (
      <ThresholdSelect
        label="必要損失数"
        value={condition.threshold}
        values={[2, 4, 6, 8]}
        onChange={(threshold) => onChange({ ...condition, threshold })}
      />
    );
  if (condition.kind === "territory")
    return (
      <>
        <label>
          到達する駒
          <select
            aria-label="敵陣到達の対象"
            value={condition.subject}
            onChange={(event) =>
              onChange({
                ...condition,
                subject: event.target.value as "self" | "king",
              })
            }
          >
            <option value="self">この駒</option>
            <option value="king">King</option>
          </select>
        </label>
        <ThresholdSelect
          label="敵陣奥からの列数"
          value={condition.depth}
          values={[1, 2, 3]}
          suffix="列以内"
          onChange={(depth) =>
            onChange({ ...condition, depth: depth as 1 | 2 | 3 })
          }
        />
      </>
    );
  if (condition.kind === "evolutions")
    return (
      <>
        <label>
          進化する陣営
          <select
            aria-label="進化数条件の陣営"
            value={condition.side}
            onChange={(event) =>
              onChange({
                ...condition,
                side: event.target.value as "ally" | "enemy",
              })
            }
          >
            <option value="ally">味方</option>
            <option value="enemy">相手</option>
          </select>
        </label>
        <ThresholdSelect
          label="必要進化数"
          value={condition.threshold}
          values={condition.side === "ally" ? [1, 2, 3, 4] : [1, 2, 3]}
          onChange={(threshold) => onChange({ ...condition, threshold })}
        />
      </>
    );
  return (
    <>
      <label>
        範囲の中心
        <select
          aria-label="周辺条件の中心"
          value={condition.center}
          onChange={(event) =>
            onChange({
              ...condition,
              center: event.target.value as "self" | "king",
            })
          }
        >
          <option value="self">この駒</option>
          <option value="king">King</option>
        </select>
      </label>
      <ThresholdSelect
        label="範囲"
        value={condition.radius}
        values={[1, 2, 3]}
        labels={["3×3", "5×5", "7×7"]}
        onChange={(radius) =>
          onChange({
            ...condition,
            radius: radius as 1 | 2 | 3,
            threshold: radius === 1 ? 1 : radius === 2 ? 2 : 3,
          })
        }
      />
      <ThresholdSelect
        label="必要な敵数"
        value={condition.threshold}
        values={
          condition.radius === 1
            ? [1, 2, 3]
            : condition.radius === 2
              ? [2, 3, 5]
              : [3, 5, 7, 9]
        }
        onChange={(threshold) => onChange({ ...condition, threshold })}
      />
    </>
  );
}
function harderCondition(condition: EvolutionCondition): EvolutionCondition {
  if (condition.kind === "territory")
    return { ...condition, depth: Math.max(1, condition.depth - 1) as 1 | 2 | 3 };
  if (condition.kind === "nearbyEnemies")
    return { ...condition, threshold: condition.threshold + 1 };
  return { ...condition, threshold: condition.threshold + (condition.kind === "captures" && condition.subject === "allies" || condition.kind === "losses" ? 2 : 1) };
}
function conditionShape(condition: EvolutionCondition) {
  if (condition.kind === "captures") return `${condition.kind}:${condition.subject}`;
  if (condition.kind === "territory") return `${condition.kind}:${condition.subject}`;
  if (condition.kind === "evolutions") return `${condition.kind}:${condition.side}`;
  if (condition.kind === "nearbyEnemies") return `${condition.kind}:${condition.center}:${condition.radius}`;
  return condition.kind;
}
function ThresholdSelect({
  label,
  value,
  values,
  labels,
  suffix = "体",
  onChange,
}: {
  label: string;
  value: number;
  values: number[];
  labels?: string[];
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {values.map((item, index) => (
          <option value={item} key={item}>
            {labels?.[index] ?? `${item}${suffix}`}
          </option>
        ))}
      </select>
    </label>
  );
}
function TransformationPatterns({
  patterns,
  onChange,
}: {
  patterns: Definition["patterns"];
  onChange: (patterns: Definition["patterns"]) => void;
}) {
  const update = (index: number, pattern: Definition["patterns"][number]) =>
    onChange(patterns.map((item, i) => (i === index ? pattern : item)));
  const toggleVector = (index: number, vector: Vec) => {
    const pattern = patterns[index],
      selected = pattern.vectors.some(
        (item) => item.dx === vector.dx && item.dy === vector.dy,
      );
    update(index, {
      ...pattern,
      vectors: selected
        ? pattern.vectors.filter(
            (item) => item.dx !== vector.dx || item.dy !== vector.dy,
          )
        : [...pattern.vectors, vector],
    });
  };
  return (
    <div className="transformation-patterns">
      {patterns.map((pattern, index) => (
        <fieldset className="growth-unlock" key={index}>
          <legend>変身後セット {index + 1}</legend>
          <label>
            種類
            <select
              aria-label={`変身後セット${index + 1}の種類`}
              value={pattern.kind}
              onChange={(event) =>
                update(
                  index,
                  event.target.value === "direction"
                    ? {
                        kind: "direction",
                        vectors: [],
                        range: 1,
                        usage: "both",
                      }
                    : event.target.value === "chain"
                      ? { kind: "chain", vectors: [], maxChains: 2, usage: "both" }
                      : event.target.value === "advance"
                        ? { kind: "advance", vectors: [], usage: "both", runup: 1, jump: 2, width: 1 }
                      : { kind: "leap", vectors: [], usage: "both" },
                )
              }
            >
              <option value="direction">方向移動</option>
              <option value="leap">固定跳躍</option>
              <option value="chain">連鎖移動</option>
              <option value="advance">躍進</option>
            </select>
          </label>
          <label>
            捕獲方式
            <select
              aria-label={`変身後セット${index + 1}の用途`}
              value={pattern.usage ?? "both"}
              disabled={pattern.kind === "chain"}
              onChange={(event) =>
                update(index, {
                  ...pattern,
                  usage: event.target.value as Usage,
                  ...(pattern.kind === "direction" &&
                  ["move", "stationary"].includes(event.target.value)
                    ? { cannon: false }
                    : {}),
                })
              }
            >
              <option value="both">移動・捕獲</option>
              <option value="move">移動専用</option>
              <option value="capture">捕獲専用</option>
              <option value="stationary">静止捕獲</option>
            </select>
          </label>
          <label>
            移動回数
            <select
              aria-label={`変身後セット${index + 1}の移動回数`}
              value={pattern.phase ?? 1}
              onChange={(event) =>
                update(index, {
                  ...pattern,
                  phase: Number(event.target.value) as 1 | 2,
                  ...(pattern.kind === "direction" && event.target.value === "2"
                    ? { cannon: false }
                    : {}),
                })
              }
            >
              <option value="1">1回目</option>
              <option value="2">2回目</option>
            </select>
          </label>
          {pattern.phase === 2 && (
            <label>
              2回目の発動方式
              <select aria-label={`変身後セット${index + 1}の発動方式`} value={pattern.secondTrigger ?? "normal"} onChange={(event) => update(index, { ...pattern, secondTrigger: event.target.value as "normal" | "after-capture" | "flight", usage: event.target.value === "after-capture" ? "move" : pattern.usage })}>
                <option value="normal">通常</option>
                <option value="after-capture">捕獲後移動</option>
                <option value="flight">飛翔</option>
              </select>
            </label>
          )}
          <label><input aria-label="変身直後一度のみ" type="checkbox" checked={!!pattern.evolvedInitialOnly} onChange={(event) => update(index, { ...pattern, evolvedInitialOnly: event.target.checked })} />進化後初回限定（コスト半額）</label>
          <label>
            <input
              type="checkbox"
              checked={!!pattern.initialOnly}
              onChange={(event) =>
                update(index, { ...pattern, initialOnly: event.target.checked })
              }
            />
            初回限定
          </label>
          {pattern.kind === "direction" ? (
            <>
              <label>
                距離
                <select
                  aria-label={`変身後セット${index + 1}の距離`}
                  value={pattern.range}
                  onChange={(event) =>
                    update(index, {
                      ...pattern,
                      range: (event.target.value === "slide"
                        ? "slide"
                        : Number(event.target.value)) as Range,
                      ...(event.target.value === "1"
                        ? {
                            cannon: false,
                            jumpAllies: 0,
                            jumpEnemies: 0,
                          }
                        : {}),
                    })
                  }
                >
                  <option value="1">1</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="slide">スライド</option>
                </select>
              </label>
              <div className="checks">
                {directions.map((vector, directionIndex) => (
                  <button
                    type="button"
                    className={
                      pattern.vectors.some(
                        (item) =>
                          item.dx === vector.dx && item.dy === vector.dy,
                      )
                        ? "active"
                        : ""
                    }
                    onClick={() => toggleVector(index, vector)}
                    key={directionIndex}
                  >
                    {dirNames[directionIndex]}
                  </button>
                ))}
              </div>
              <label>
                味方飛び越し
                <select
                  disabled={pattern.range === 1 || !!pattern.cannon}
                  value={jumpLimit(pattern.jumpAllies, pattern.canJump)}
                  onChange={(event) =>
                    update(index, {
                      ...pattern,
                      jumpAllies: Number(event.target.value) as 0 | 1 | 2,
                    })
                  }
                >
                  <option value="0">なし</option>
                  <option value="1">1枚</option>
                  <option value="2">2枚</option>
                </select>
              </label>
              <label>
                敵飛び越し
                <select
                  disabled={pattern.range === 1 || !!pattern.cannon}
                  value={jumpLimit(pattern.jumpEnemies, pattern.canJump)}
                  onChange={(event) =>
                    update(index, {
                      ...pattern,
                      jumpEnemies: Number(event.target.value) as 0 | 1 | 2,
                    })
                  }
                >
                  <option value="0">なし</option>
                  <option value="1">1枚</option>
                  <option value="2">2枚</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  disabled={
                    pattern.range === 1 ||
                    pattern.phase === 2 ||
                    ["move", "stationary"].includes(pattern.usage ?? "both") ||
                    !!pattern.jumpAllies ||
                    !!pattern.jumpEnemies
                  }
                  checked={!!pattern.cannon}
                  onChange={(event) =>
                    update(index, { ...pattern, cannon: event.target.checked })
                  }
                />
                キャノン捕獲
              </label>
            </>
          ) : pattern.kind === "chain" ? (
            <>
              <label>最大連鎖数<select value={pattern.maxChains} onChange={(event) => update(index, { ...pattern, maxChains: Number(event.target.value) as 2 | 3 | 4 })}><option value="2">2連鎖</option><option value="3">3連鎖</option><option value="4">4連鎖</option></select></label>
              <div className="checks">
                {chainDirectionIndexes.map((directionIndex) => {
                  const vector = directions[directionIndex];
                  return <button type="button" className={pattern.vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy) ? "active" : ""} onClick={() => toggleVector(index, vector)} key={directionIndex}>{dirNames[directionIndex]}</button>;
                })}
              </div>
              <p>変身後料金は実連鎖数−1で計算します。</p>
            </>
          ) : pattern.kind === "advance" ? (
            <>
              <label>助走距離<select aria-label={`変身後セット${index + 1}の助走距離`} value={pattern.runup} onChange={(event) => update(index, { ...pattern, runup: Number(event.target.value) as 1 | 2 })}><option value="1">1マス</option><option value="2">2マス</option></select></label>
              <label>跳躍距離<input aria-label={`変身後セット${index + 1}の跳躍距離`} type="number" min="1" step="1" value={pattern.jump} onChange={(event) => update(index, { ...pattern, jump: Math.max(1, Math.trunc(Number(event.target.value) || 1)) })} /></label>
              <label>着地点幅<select aria-label={`変身後セット${index + 1}の着地点幅`} value={pattern.width} onChange={(event) => update(index, { ...pattern, width: Number(event.target.value) as 1 | 3 })}><option value="1">基準地点のみ</option><option value="3">基準地点と前後1マス</option></select></label>
              <div className="checks">{directions.map((vector, directionIndex) => <button type="button" className={pattern.vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy) ? "active" : ""} onClick={() => toggleVector(index, vector)} key={directionIndex}>{dirNames[directionIndex]}</button>)}</div>
              <p>跳躍距離の推奨は1～7、幅3は2以上です。跳躍区間の駒は無視します。</p>
            </>
          ) : (
            <>
              <LeapPicker
                pattern={pattern}
                onToggle={(vector) => toggleVector(index, vector)}
              />
              <label><input type="checkbox" checked={!!pattern.tracking} onChange={(event) => update(index, { ...pattern, tracking: event.target.checked ? { duration: 1 } : undefined })} />追跡 (+5)</label>
              {pattern.tracking && <label>追跡期限<select value={pattern.tracking.duration} onChange={(event) => update(index, { ...pattern, tracking: { duration: Number(event.target.value) as 1 | 2 } })}><option value="1">1手</option><option value="2">2手</option></select></label>}
            </>
          )}
          <button
            type="button"
            disabled={patterns.length === 1}
            onClick={() => onChange(patterns.filter((_, i) => i !== index))}
          >
            セット削除
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={patterns.length >= 4}
        onClick={() =>
          onChange([
            ...patterns,
            { kind: "direction", vectors: [], range: 1, usage: "both" },
          ])
        }
      >
        変身後セットを追加
      </button>
    </div>
  );
}
function Editor({
  all,
  onSave,
  onDelete,
}: {
  all: Definition[];
  onSave: (d: Definition) => void;
  onDelete: (id: string) => void;
}) {
  const [d, setD] = useState(blank);
  const [growthStageIndex, setGrowthStageIndex] = useState(0);
  const editing = all.some((x) => x.id === d.id);
  const normalizedSymbol = d.symbol.trim().toUpperCase();
  const usedSymbols = all
    .filter((item) => item.id !== d.id)
    .map((item) => item.symbol.toUpperCase())
    .sort();
  const symbolState = !normalizedSymbol
    ? "記号を入力してください。"
    : (RESERVED_SYMBOLS as readonly string[]).includes(normalizedSymbol)
      ? "標準駒の予約記号です。"
      : usedSymbols.includes(normalizedSymbol)
        ? "別のオリジナル駒が使用中です。"
        : /^[A-Z]{1,2}$/.test(normalizedSymbol)
          ? "使用可能です。"
          : "英字1～2文字で入力してください。";
  const updatePattern = (
    index: number,
    pattern: Definition["patterns"][number],
  ) =>
    setD({
      ...d,
      patterns: d.patterns.map((p, i) => (i === index ? pattern : p)),
    });
  const stageList = d.growth ? growthStages(d.growth) : [];
  const activeGrowthStage = stageList[Math.min(growthStageIndex, stageList.length - 1)];
  const writeGrowthStage = (
    index: number,
    stage: (typeof stageList)[number],
  ) => {
    if (!d.growth) return;
    if (d.growth.stages) {
      const stages = [...d.growth.stages];
      stages[index] = stage;
      setD({ ...d, growth: { ...d.growth, stages } });
    } else {
      setD({
        ...d,
        growth: {
          ...d.growth,
          condition: stage.condition,
          unlockCrown: stage.unlockCrown,
          unlocks: stage.unlocks,
          localSwap: stage.localSwap,
          globalSwap: stage.globalSwap,
        },
      });
    }
  };
  const setGrowthCondition = (condition: EvolutionCondition) => {
    if (!activeGrowthStage) return;
    if (d.growth?.stages && conditionShape(condition) !== conditionShape(activeGrowthStage.condition)) {
      const stages = d.growth.stages.map((stage, index) => ({
        ...stage,
        condition: index === 0 ? condition : harderCondition(condition),
      }));
      setD({ ...d, growth: { ...d.growth, stages } });
      return;
    }
    writeGrowthStage(growthStageIndex, { ...activeGrowthStage, condition });
  };
  const updateUnlock = (
    index: number,
    values: Partial<NonNullable<Definition["growth"]>["unlocks"][number]>,
  ) => {
    if (!d.growth) return;
    if (!activeGrowthStage) return;
    const current = activeGrowthStage.unlocks[index] ?? {};
    const next = { ...current, ...values };
    const unlocks = { ...activeGrowthStage.unlocks };
    if (Object.values(next).some(Boolean)) unlocks[index] = next;
    else delete unlocks[index];
    writeGrowthStage(growthStageIndex, { ...activeGrowthStage, unlocks });
  };
  const toggle = (index: number, v: Vec) => {
    const pattern = d.patterns[index];
    const selected = pattern.vectors.some(
      (x) => x.dx === v.dx && x.dy === v.dy,
    );
    updatePattern(index, {
      ...pattern,
      vectors: selected
        ? pattern.vectors.filter((x) => x.dx !== v.dx || x.dy !== v.dy)
        : [...pattern.vectors, v],
    });
  };
  const e = [
      ...errors(d, all),
      ...(!d.facility && d.patterns.some((pattern) => !pattern.vectors.length)
        ? ["各移動セットに移動先が必要です。"]
        : []),
    ],
    growthPricing = growthCost(d),
    directionPricing = directionCostBreakdown(d.facility ? [] : d.patterns),
    n = definitionCost(d),
    canSave = !e.length && (editing || all.length < MAX_DEFINITIONS);
  return (
    <section>
      <h2>駒エディター</h2>
      <div className="editor">
        <div className="panel form">
          <label>
            名前
            <input
              value={d.name}
              maxLength={20}
              onChange={(x) => setD({ ...d, name: x.target.value })}
            />
          </label>
          <label>
            記号
            <input
              value={d.symbol}
              maxLength={2}
              onChange={(x) =>
                setD({ ...d, symbol: x.target.value.toUpperCase() })
              }
            />
          </label>
          <div className="symbol-guide">
            <p
              className={
                symbolState === "使用可能です。" ? "available" : "error"
              }
            >
              {symbolState}
            </p>
            <p>
              <b>標準予約：</b> {RESERVED_SYMBOLS.join(" ")}
            </p>
            <p>
              <b>使用中：</b>{" "}
              {usedSymbols.length ? usedSymbols.join(" ") : "なし"}
            </p>
          </div>
          <label>施設能力
            <select aria-label="施設能力" value={d.facility?.kind ?? "none"} onChange={(event) => {
              const kind = event.target.value;
              setD({ ...d, facility: kind === "fortress" ? { kind } : kind === "watchtower" ? { kind, directions: "orthogonal", radius: 1 } : kind === "wagon" ? { kind } : undefined, isCrown: kind === "none" ? d.isCrown : false, command: kind === "none" ? d.command : undefined });
            }}>
              <option value="none">なし</option><option value="fortress">城塞 (+8)</option><option value="watchtower">見張り台 (+10)</option><option value="wagon">馬車 (+12)</option>
            </select>
          </label>
          {d.facility?.kind === "watchtower" && <label>監視方向<select aria-label="見張り台の監視方向" value={d.facility.directions} onChange={(event) => setD({ ...d, facility: { ...d.facility as Extract<NonNullable<Definition["facility"]>, { kind: "watchtower" }>, directions: event.target.value as "orthogonal" | "diagonal" } })}><option value="orthogonal">十字4方向</option><option value="diagonal">斜め4方向</option></select></label>}
          {d.facility && <p>施設は移動セットを使用できません。封印中は施設能力が停止します。</p>}
          <fieldset disabled={!!d.facility} className="pattern-list">
            {d.patterns.map((pattern, index) => (
              <fieldset className="pattern-card" key={index}>
                <legend>移動セット {index + 1}</legend>
                <div className="pattern-head">
                  <select
                    aria-label={`移動セット${index + 1}の種類`}
                    value={pattern.kind}
                    onChange={(x) =>
                      updatePattern(
                        index,
                        x.target.value === "direction"
                          ? {
                              kind: "direction",
                              vectors: [],
                              range: 1,
                              usage: "both",
                              initialOnly: false,
                              cannon: false,
                              jumpAllies: 0,
                              jumpEnemies: 0,
                            }
                          : x.target.value === "chain"
                            ? { kind: "chain", vectors: [], maxChains: 2, usage: "both", initialOnly: false }
                            : x.target.value === "advance"
                              ? { kind: "advance", vectors: [], usage: "both", runup: 1, jump: 2, width: 1, initialOnly: false }
                          : {
                              kind: "leap",
                              vectors: [],
                              usage: "both",
                              initialOnly: false,
                            },
                      )
                    }
                  >
                    <option value="direction">方向移動</option>
                    <option value="leap">固定跳躍</option>
                    <option value="chain">連鎖移動</option>
                    <option value="advance">躍進</option>
                  </select>
                  <button
                    disabled={d.patterns.length === 1}
                    onClick={() =>
                      setD({
                        ...d,
                        patterns: d.patterns.filter((_, i) => i !== index),
                        growth: d.growth
                          ? {
                              ...d.growth,
                              unlocks: Object.fromEntries(
                                Object.entries(d.growth.unlocks)
                                  .filter(([key]) => Number(key) !== index)
                                  .map(([key, value]) => [
                                    Number(key) > index
                                      ? Number(key) - 1
                                      : Number(key),
                                    value,
                                  ]),
                              ),
                              stages: d.growth.stages?.map((stage) => ({
                                ...stage,
                                unlocks: Object.fromEntries(
                                  Object.entries(stage.unlocks)
                                    .filter(([key]) => Number(key) !== index)
                                    .map(([key, value]) => [Number(key) > index ? Number(key) - 1 : Number(key), value]),
                                ),
                              })),
                            }
                          : undefined,
                      })
                    }
                  >
                    セット削除
                  </button>
                </div>
                <label>
                  捕獲方式
                  <select
                    aria-label={`移動セット${index + 1}の用途`}
                    value={pattern.usage ?? "both"}
                    disabled={pattern.phase === 2 && (pattern.secondTrigger ?? "normal") !== "flight"}
                    onChange={(event) =>
                      updatePattern(index, {
                        ...pattern,
                        usage: event.target.value as Usage,
                        ...(pattern.kind === "direction" &&
                        event.target.value === "move"
                          ? { cannon: false }
                          : {}),
                      })
                    }
                  >
                    <option value="both">移動・捕獲</option>
                    <option value="move">移動専用</option>
                    {pattern.kind !== "chain" && <option value="capture">捕獲専用</option>}
                    {pattern.kind !== "chain" && <option value="stationary">静止捕獲</option>}
                  </select>
                </label>
                <label>
                  移動回数
                  <select
                    disabled={pattern.kind === "chain" || pattern.kind === "advance"}
                    aria-label={`移動セット${index + 1}の移動回数`}
                    value={pattern.phase ?? 1}
                    onChange={(event) =>
                      updatePattern(index, {
                        ...pattern,
                        phase: Number(event.target.value) as 1 | 2,
                        usage: event.target.value === "2" ? "move" : pattern.usage,
                        ...(pattern.kind === "direction" &&
                        event.target.value === "2"
                          ? { cannon: false }
                          : {}),
                      })
                    }
                  >
                    <option value="1">1回目</option>
                    <option value="2">2回目（追加コスト）</option>
                  </select>
                </label>
                {pattern.phase === 2 && (
                  <label>
                    2回目の発動方式
                    <select aria-label={`移動セット${index + 1}の発動方式`} value={pattern.secondTrigger ?? "normal"} onChange={(event) => updatePattern(index, { ...pattern, secondTrigger: event.target.value as "normal" | "after-capture" | "flight", evolutionOnly: event.target.value !== "normal" ? true : pattern.evolutionOnly, usage: event.target.value === "flight" ? pattern.usage : "move" })}>
                      <option value="normal">通常</option><option value="after-capture">捕獲後移動（進化限定）</option><option value="flight">飛翔（進化限定）</option>
                    </select>
                  </label>
                )}
                {pattern.phase === 2 && (pattern.secondTrigger ?? "normal") === "normal" && (
                  <p>通常の2回目は移動専用です。捕獲は成長後の解放で追加できます。</p>
                )}
                <label><input type="checkbox" checked={!!pattern.evolutionOnly} onChange={(event) => updatePattern(index, { ...pattern, evolutionOnly: event.target.checked })} />成長・変身後限定</label>
                <label><input aria-label="進化直後一度のみ" type="checkbox" checked={!!pattern.evolvedInitialOnly} onChange={(event) => updatePattern(index, { ...pattern, evolvedInitialOnly: event.target.checked })} />進化後初回限定（コスト半額）</label>
                <label>
                  <input
                    type="checkbox"
                    checked={!!pattern.initialOnly}
                    onChange={(event) =>
                      updatePattern(index, {
                        ...pattern,
                        initialOnly: event.target.checked,
                      })
                    }
                  />
                  初回限定（基本移動コスト半額）
                </label>
                {pattern.kind === "direction" ? (
                  <>
                    <label>
                      距離
                      <select
                        value={pattern.range}
                        onChange={(x) =>
                          updatePattern(index, {
                            ...pattern,
                            range: (x.target.value === "slide"
                              ? "slide"
                              : Number(x.target.value)) as Range,
                            jumpAllies:
                              x.target.value === "1" ? 0 : pattern.jumpAllies,
                            jumpEnemies:
                              x.target.value === "1" ? 0 : pattern.jumpEnemies,
                            cannon:
                              x.target.value === "1" ? false : pattern.cannon,
                            canJump: undefined,
                          })
                        }
                      >
                        <option value="1">1</option>
                        <option value="2">2</option>
                        <option value="3">3</option>
                        <option value="slide">スライド</option>
                      </select>
                    </label>
                    <div className="checks">
                      {directions.map((v, i) => (
                        <button
                          className={
                            pattern.vectors.some(
                              (x) => x.dx === v.dx && x.dy === v.dy,
                            )
                              ? "active"
                              : ""
                          }
                          onClick={() => toggle(index, v)}
                          key={i}
                        >
                          {dirNames[i]}
                        </button>
                      ))}
                    </div>
                    <label>
                      味方飛び越し上限
                      <select
                        disabled={pattern.range === 1}
                        value={
                          pattern.range === 1
                            ? 0
                            : jumpLimit(pattern.jumpAllies, pattern.canJump)
                        }
                        onChange={(x) =>
                          updatePattern(index, {
                            ...pattern,
                            jumpAllies: Number(x.target.value) as 0 | 1 | 2,
                            cannon: Number(x.target.value)
                              ? false
                              : pattern.cannon,
                            canJump: undefined,
                          })
                        }
                      >
                        <option value="0">0枚</option>
                        <option value="1">1枚</option>
                        <option value="2">2枚</option>
                      </select>
                    </label>
                    <label>
                      敵飛び越し上限
                      <select
                        disabled={pattern.range === 1}
                        value={
                          pattern.range === 1
                            ? 0
                            : jumpLimit(pattern.jumpEnemies, pattern.canJump)
                        }
                        onChange={(x) =>
                          updatePattern(index, {
                            ...pattern,
                            jumpEnemies: Number(x.target.value) as 0 | 1 | 2,
                            cannon: Number(x.target.value)
                              ? false
                              : pattern.cannon,
                            canJump: undefined,
                          })
                        }
                      >
                        <option value="0">0枚</option>
                        <option value="1">1枚</option>
                        <option value="2">2枚</option>
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        disabled={
                          pattern.range === 1 ||
                          (pattern.usage ?? "both") === "move" ||
                          (pattern.usage ?? "both") === "stationary" ||
                          pattern.phase === 2
                        }
                        checked={!!pattern.cannon}
                        onChange={(event) =>
                          updatePattern(index, {
                            ...pattern,
                            cannon: event.target.checked,
                            jumpAllies: event.target.checked
                              ? 0
                              : pattern.jumpAllies,
                            jumpEnemies: event.target.checked
                              ? 0
                              : pattern.jumpEnemies,
                            canJump: event.target.checked
                              ? undefined
                              : pattern.canJump,
                          })
                        }
                      />
                      キャノン捕獲（スクリーン1枚必須）
                    </label>
                    <label>
                      敵すり抜け
                      <select disabled={pattern.range === 1 || !!pattern.cannon || !!pattern.jumpEnemies} value={pattern.passEnemies ?? 0} onChange={(event) => {
                        const passEnemies = Number(event.target.value) as 0 | 1 | 2;
                        updatePattern(index, { ...pattern, passEnemies, passCapture: passEnemies === 2 ? (pattern.passCapture ?? "first") : undefined });
                      }}>
                        <option value="0">なし</option><option value="1">敵1枚まで (+2/方向)</option><option value="2">敵2枚まで</option>
                      </select>
                    </label>
                    {pattern.passEnemies === 2 && <label>
                      すり抜け捕獲対象
                      <select value={pattern.passCapture ?? "first"} onChange={(event) => updatePattern(index, { ...pattern, passCapture: event.target.value as "first" | "last" })}>
                        <option value="first">先頭 (+2/方向)</option><option value="last">最後 (+3/方向)</option>
                      </select>
                    </label>}
                    <label><input type="checkbox" disabled={pattern.range === 1} checked={!!pattern.charge} onChange={(event) => updatePattern(index, { ...pattern, charge: event.target.checked })} />突進（最遠停止・距離コスト軽減）</label>
                    <label><input type="checkbox" disabled={(pattern.usage ?? "both") === "stationary" || !!pattern.cannon || pattern.phase === 2} checked={!!pattern.recoil} onChange={(event) => updatePattern(index, { ...pattern, recoil: event.target.checked })} />反動捕獲 (+3)</label>
                  </>
                ) : pattern.kind === "chain" ? (
                  <>
                    <label>最大連鎖数<select value={pattern.maxChains} onChange={(event) => updatePattern(index, { ...pattern, maxChains: Number(event.target.value) as 2 | 3 | 4, evolutionOnly: event.target.value === "4" ? true : pattern.evolutionOnly })}><option value="2">2連鎖</option><option value="3">3連鎖</option><option value="4">4連鎖（成長・変身後限定）</option></select></label>
                    <div className="checks">
                      {chainDirectionIndexes.map((directionIndex) => {
                        const vector = directions[directionIndex];
                        return <button className={pattern.vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy) ? "active" : ""} onClick={() => toggle(index, vector)} key={directionIndex}>{dirNames[directionIndex]}</button>;
                      })}
                    </div>
                    <p>1連鎖1マス。直前方向の逆は禁止。捕獲すると連鎖を終了します。</p>
                  </>
                ) : pattern.kind === "advance" ? (
                  <>
                    <label>助走距離<select aria-label={`移動セット${index + 1}の助走距離`} value={pattern.runup} onChange={(event) => updatePattern(index, { ...pattern, runup: Number(event.target.value) as 1 | 2 })}><option value="1">1マス</option><option value="2">2マス</option></select></label>
                    <label>跳躍距離<input aria-label={`移動セット${index + 1}の跳躍距離`} type="number" min="1" step="1" value={pattern.jump} onChange={(event) => updatePattern(index, { ...pattern, jump: Math.max(1, Math.trunc(Number(event.target.value) || 1)) })} /></label>
                    <label>着地点幅<select aria-label={`移動セット${index + 1}の着地点幅`} value={pattern.width} onChange={(event) => updatePattern(index, { ...pattern, width: Number(event.target.value) as 1 | 3 })}><option value="1">基準地点のみ</option><option value="3">基準地点と前後1マス</option></select></label>
                    <div className="checks">{directions.map((vector, directionIndex) => <button className={pattern.vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy) ? "active" : ""} onClick={() => toggle(index, vector)} key={directionIndex}>{dirNames[directionIndex]}</button>)}</div>
                    <p>跳躍距離の推奨は1～7、幅3は2以上です。幅3は進行方向上の基準地点と前後1マスです。</p>
                  </>
                ) : (
                  <>
                    <p>到達地点を選択（移動専用+2、その他+3／地点）</p>
                    <LeapPicker
                      pattern={pattern}
                      onToggle={(v) => toggle(index, v)}
                    />
                    <div className="row">
                      <button
                        onClick={() =>
                          updatePattern(index, {
                            ...pattern,
                            vectors: knightVectors,
                          })
                        }
                      >
                        ナイト型
                      </button>
                      <button
                        onClick={() =>
                          updatePattern(index, { ...pattern, vectors: [] })
                        }
                      >
                        全解除
                      </button>
                    </div>
                    <label><input type="checkbox" disabled={(pattern.usage ?? "both") !== "move"} checked={!!pattern.tracking} onChange={(event) => updatePattern(index, { ...pattern, tracking: event.target.checked ? { duration: 1 } : undefined })} />追跡 (+5)</label>
                    {pattern.tracking && <label>追跡期限<select value={pattern.tracking.duration} onChange={(event) => updatePattern(index, { ...pattern, tracking: { duration: Number(event.target.value) as 1 | 2 } })}><option value="1">1手</option><option value="2">2手</option></select></label>}
                  </>
                )}
              </fieldset>
            ))}
          </fieldset>
          <button
            disabled={d.patterns.length >= 4}
            onClick={() =>
              setD({
                ...d,
                patterns: [
                  ...d.patterns,
                  {
                    kind: "direction",
                    vectors: [],
                    range: 1,
                    usage: "both",
                    phase: 1,
                    initialOnly: false,
                    cannon: false,
                    jumpAllies: 0,
                    jumpEnemies: 0,
                  },
                ],
              })
            }
          >
            移動セットを追加
          </button>
          <label>
            <input
              type="checkbox"
              checked={d.isCrown}
              onChange={(x) =>
                setD({
                  ...d,
                  isCrown: x.target.checked,
                  crownType: x.target.checked ? (d.crownType ?? "domination") : undefined,
                  growth: x.target.checked && d.growth
                    ? {
                        ...d.growth,
                        unlockCrown: false,
                        stages: d.growth.stages?.map((stage) => ({ ...stage, unlockCrown: false })),
                      }
                    : d.growth,
                })
              }
            />
            王冠 (+25)
          </label>
          {d.isCrown && <label>王冠の種類<select aria-label="王冠の種類" value={d.crownType ?? "domination"} onChange={(event) => setD({ ...d, crownType: event.target.value as Definition["crownType"] })}><option value="domination">制圧の王冠</option><option value="guardian">守護の王冠</option><option value="prosperity">繁栄の王冠</option></select></label>}
          {d.isCrown && d.crownType && <CrownGuide type={d.crownType} />}
          {!d.facility && <CommandEditor value={d.command} onChange={(command) => setD({ ...d, command })} />}
          <fieldset className="pattern-card">
            <legend>特殊能力</legend>
            <p>成長・変身限定の能力は、進化方式を設定した駒だけで有効になります。</p>
            <label><input type="checkbox" checked={!!d.dark} onChange={(event) => setD({ ...d, dark: event.target.checked })} />暗躍 (+8・成長/変身限定)</label>
            <label><input type="checkbox" checked={!!d.zeroBody} onChange={(event) => setD({ ...d, zeroBody: event.target.checked })} />零体（3手番で消滅・移動時は両軍2枚飛び越し）</label>
            <label><input type="checkbox" checked={!!d.barrier} onChange={(event) => setD({ ...d, barrier: event.target.checked })} />結界 (+4)</label>
            <label><input type="checkbox" checked={!!d.deathbind} onChange={(event) => setD({ ...d, deathbind: event.target.checked })} />道連れ (+9・成長/変身限定)</label>
            <label><input type="checkbox" checked={!!d.rebirth} onChange={(event) => setD({ ...d, rebirth: event.target.checked ? { ...d.rebirth } : undefined })} />再生 (+8)</label>
            {d.rebirth && d.summoning?.timing === "split" && <label><input type="checkbox" checked={!!d.rebirth.splitAllowed} onChange={(event) => setD({ ...d, rebirth: { ...d.rebirth!, splitAllowed: event.target.checked } })} />分裂後再生 (+5)</label>}
            {d.rebirth && (d.growth || d.transformation) && (() => {
              const enabled = !!d.rebirth?.enhancement;
              const at = d.rebirth?.enhancedAt ?? (d.transformation ? "transformation" : 1);
              const active = at === "transformation"
                ? transformedDefinition(d)
                : evolvedDefinition(d, at);
              const patternIndex = Math.min(d.rebirth?.enhancedPattern ?? 0, Math.max(0, active.patterns.length - 1));
              const pattern = active.patterns[patternIndex];
              const enhancement: GrowthUnlock = d.rebirth?.enhancement ?? {};
              const setEnhancement = (values: Partial<GrowthUnlock>) =>
                setD({ ...d, rebirth: { ...d.rebirth!, enhancedAt: at, enhancedPattern: patternIndex, enhancement: { ...enhancement, ...values } } });
              return <>
                <label><input type="checkbox" checked={enabled} onChange={(event) => setD({ ...d, rebirth: { ...d.rebirth!, enhancedAt: event.target.checked ? at : undefined, enhancedPattern: event.target.checked ? patternIndex : undefined, enhancement: event.target.checked ? enhancement : undefined } })} />強化再生（強化差分コスト）</label>
                {enabled && <>
                  <label>強化が有効になる状態<select value={at} onChange={(event) => {
                    const nextAt = event.target.value === "transformation" ? "transformation" : Number(event.target.value) as 1 | 2;
                    setD({ ...d, rebirth: { ...d.rebirth!, enhancedAt: nextAt, enhancedPattern: 0 } });
                  }}>
                    {d.transformation && <option value="transformation">変身後</option>}
                    {d.growth && <option value="1">成長 第1段階後</option>}
                    {d.growth && growthStages(d.growth).length >= 2 && <option value="2">成長 第2段階後</option>}
                  </select></label>
                  <label>強化対象<select value={patternIndex} onChange={(event) => setD({ ...d, rebirth: { ...d.rebirth!, enhancedPattern: Number(event.target.value), enhancement: {} } })}>
                    {active.patterns.map((_, index) => <option key={index} value={index}>移動セット {index + 1}</option>)}
                  </select></label>
                  {pattern && <>
                    {(pattern.usage ?? "both") === "move" && <label><input type="checkbox" checked={!!enhancement.capture} onChange={(event) => setEnhancement({ capture: event.target.checked, stationary: false })} />通常捕獲を追加</label>}
                    {(pattern.usage ?? "both") === "move" && <label><input type="checkbox" checked={!!enhancement.stationary} onChange={(event) => setEnhancement({ stationary: event.target.checked, capture: false })} />静止捕獲を追加</label>}
                    {pattern.kind === "direction" && <label>再生後の距離<select value={enhancement.range ?? pattern.range} onChange={(event) => setEnhancement({ range: (event.target.value === "slide" ? "slide" : Number(event.target.value)) as Range })}>
                      {[1,2,3].filter((value) => typeof pattern.range === "number" && value >= pattern.range).map((value) => <option key={value} value={value}>{value}</option>)}<option value="slide">スライド</option>
                    </select></label>}
                    {pattern.kind === "direction" && (enhancement.range ?? pattern.range) !== 1 && <>
                      <label>再生後の味方飛び越し<select value={enhancement.jumpAllies ?? 0} onChange={(event) => setEnhancement({ jumpAllies: Number(event.target.value) as 0|1|2 })}><option value="0">なし</option><option value="1">1枚</option><option value="2">2枚</option></select></label>
                      <label>再生後の敵飛び越し<select value={enhancement.jumpEnemies ?? 0} onChange={(event) => setEnhancement({ jumpEnemies: Number(event.target.value) as 0|1|2 })}><option value="0">なし</option><option value="1">1枚</option><option value="2">2枚</option></select></label>
                      <label><input type="checkbox" checked={!!enhancement.cannon} onChange={(event) => setEnhancement({ cannon: event.target.checked })} />追加キャノン捕獲</label>
                    </>}
                    {pattern.kind === "leap" && <>
                      <p>再生後の固定跳躍点</p>
                      <LeapPicker pattern={{ ...pattern, vectors: enhancement.vectors ?? pattern.vectors }} onToggle={(vector) => {
                        const vectors = enhancement.vectors ?? pattern.vectors;
                        const selected = vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy);
                        setEnhancement({ vectors: selected ? vectors.filter((item) => item.dx !== vector.dx || item.dy !== vector.dy) : [...vectors, vector] });
                      }} />
                    </>}
                  </>}
                </>}
              </>;
            })()}
            <label><input type="checkbox" checked={!!d.devotion} onChange={(event) => setD({ ...d, devotion: event.target.checked })} />献身 (+7・成長/変身限定)</label>
            <label><input type="checkbox" checked={!!d.seal} onChange={(event) => setD({ ...d, seal: event.target.checked })} />封印 (+5・成長/変身限定)</label>
            <label><input type="checkbox" checked={!!d.eagleHunt} onChange={(event) => setD({ ...d, eagleHunt: event.target.checked, eagleTraining: event.target.checked ? (d.eagleTraining ?? "coordination") : undefined })} />鷹狩 (+5・成長/変身限定)</label>
            {d.eagleHunt && <label>育成方式<select value={d.eagleTraining ?? "coordination"} onChange={(event) => setD({ ...d, eagleTraining: event.target.value as "coordination" | "hunting" | "support" })}><option value="coordination">連携型：契約者と位置交換</option><option value="hunting">狩猟型：契約者周辺へ移動捕獲</option><option value="support">援護型：位置交換＋同色マス静止捕獲</option></select></label>}
            <label><input type="checkbox" checked={!!d.demonContract} onChange={(event) => setD({ ...d, demonContract: event.target.checked })} />魔神との契約 (+3・成長/変身限定)</label>
            <label><input type="checkbox" checked={!!d.dogHunt} onChange={(event) => setD({ ...d, dogHunt: event.target.checked, dogTraining: event.target.checked ? (d.dogTraining ?? "hunting") : undefined })} />犬猟 (+5・成長/変身限定)</label>
            {d.dogHunt && <label>育成方式<select value={d.dogTraining ?? "hunting"} onChange={(event) => setD({ ...d, dogTraining: event.target.value as "hunting" | "coordination" | "scouting" })}><option value="hunting">狩猟型：加速・捕獲特化</option><option value="coordination">連携型：通常連鎖</option><option value="scouting">索敵型：移動専用・加速</option></select></label>}
          </fieldset>
          <fieldset className="pattern-card growth-card">
            <legend>成長</legend>
            <label>
              進化方式
              <select
                aria-label="進化方式"
                value={d.growth ? "growth" : d.transformation ? "transformation" : d.summoning ? "summoning" : "none"}
                onChange={(event) =>
                  setD({
                    ...d,
                    growth:
                      event.target.value === "growth"
                        ? {
                            condition: {
                              kind: "captures",
                              subject: "self",
                              threshold: 1,
                            },
                            unlocks: {},
                          }
                        : undefined,
                    transformation:
                      event.target.value === "transformation"
                        ? {
                            condition: {
                              kind: "captures",
                              subject: "self",
                              threshold: 1,
                            },
                            name: "",
                            symbol: "",
                            patterns: [
                              {
                                kind: "direction",
                                vectors: [],
                                range: 1,
                                usage: "both",
                              },
                            ],
                          }
                        : undefined,
                    summoning:
                      event.target.value === "summoning"
                        ? { condition: { kind: "captures", subject: "self", threshold: 1 }, timing: "summon", range: "adjacent", name: "", symbol: "", patterns: [{ kind: "direction", vectors: [], range: 1, usage: "both" }] }
                        : undefined,
                  })
                }
              >
                <option value="none">なし</option>
                <option value="summoning">召喚・継承・分裂</option>
                <option value="growth">成長</option>
                <option value="transformation">変身</option>
              </select>
            </label>
            {d.growth && activeGrowthStage && (
              <>
                <div className="growth-stage-tabs">
                  {stageList.map((_, index) => (
                    <button type="button" className={growthStageIndex === index ? "active" : ""} onClick={() => setGrowthStageIndex(index)} key={index}>
                      段階{index + 1}
                    </button>
                  ))}
                  {stageList.length < 2 ? (
                    <button type="button" onClick={() => {
                      const first = stageList[0];
                      setD({ ...d, growth: { ...d.growth!, stages: [first, { ...structuredClone(first), condition: harderCondition(first.condition) }] } });
                      setGrowthStageIndex(1);
                    }}>段階2を追加</button>
                  ) : (
                    <button type="button" onClick={() => {
                      const first = stageList[0];
                      setD({ ...d, growth: { ...d.growth!, stages: undefined, condition: first.condition, unlockCrown: first.unlockCrown, crownType: first.crownType, command: first.command, unlocks: first.unlocks, localSwap: first.localSwap, globalSwap: first.globalSwap } });
                      setGrowthStageIndex(0);
                    }}>段階2を削除</button>
                  )}
                </div>
                <p>段階ごとの能力は、前の段階を含む累積設定です。</p>
                <label>
                  条件カテゴリー
                  <select
                    aria-label="成長条件カテゴリー"
                    value={activeGrowthStage.condition.kind}
                    onChange={(event) => {
                      const kind = event.target.value;
                      setGrowthCondition(
                        kind === "losses"
                          ? { kind, threshold: 2 }
                          : kind === "territory"
                            ? { kind, subject: "self", depth: 3 }
                            : kind === "evolutions"
                              ? {
                                  kind,
                                  side: "ally",
                                  threshold: 1,
                                }
                              : kind === "nearbyEnemies"
                                ? {
                                    kind,
                                    center: "self",
                                    radius: 1,
                                    threshold: 1,
                                  }
                                : {
                                    kind: "captures",
                                    subject: "self",
                                    threshold: 1,
                                  },
                      );
                    }}
                  >
                    <option value="captures">捕獲数</option>
                    <option value="losses">自陣営の損失数</option>
                    <option value="territory">敵陣到達</option>
                    <option value="evolutions">進化数</option>
                    <option value="nearbyEnemies">周辺の敵数</option>
                  </select>
                </label>
                <GrowthConditionFields
                  condition={activeGrowthStage.condition}
                  onChange={setGrowthCondition}
                />
                <label>
                  <input
                    type="checkbox"
                    disabled={d.isCrown}
                    checked={!!activeGrowthStage.unlockCrown}
                    onChange={(event) =>
                      writeGrowthStage(growthStageIndex, { ...activeGrowthStage, unlockCrown: event.target.checked, crownType: event.target.checked ? (activeGrowthStage.crownType ?? "domination") : undefined })
                    }
                  />
                  成長後にCrown化
                </label>
                {activeGrowthStage.unlockCrown && <label>成長後の王冠種類<select aria-label={`成長段階${growthStageIndex + 1}の王冠種類`} value={activeGrowthStage.crownType ?? "domination"} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, crownType: event.target.value as NonNullable<typeof activeGrowthStage.crownType> })}><option value="domination">制圧の王冠</option><option value="guardian">守護の王冠</option><option value="prosperity">繁栄の王冠</option></select></label>}
                {activeGrowthStage.unlockCrown && activeGrowthStage.crownType && <CrownGuide type={activeGrowthStage.crownType} />}
                {!d.facility && <CommandEditor label={`成長段階${growthStageIndex + 1}の指揮`} value={activeGrowthStage.command ?? d.command} onChange={(command) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, command })} />}
                <label><input type="checkbox" checked={!!activeGrowthStage.localSwap} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, localSwap: event.target.checked })} />成長後に近接交換 (+3)</label>
                <label><input type="checkbox" checked={!!activeGrowthStage.globalSwap} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, globalSwap: event.target.checked })} />成長後に全域交換・1回 (+5)</label>
                {d.zeroBody && <label>零体の寿命回復<select value={activeGrowthStage.zeroRecovery ?? 0} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, zeroRecovery: Number(event.target.value) as 0 | 1 | 2, overcomeZero: false })}><option value="0">なし</option><option value="1">+1手番 (+3)</option><option value="2">+2手番 (+6)</option></select></label>}
                {d.facility?.kind === "watchtower" && <label><input aria-label="成長後の捕捉範囲2" type="checkbox" checked={activeGrowthStage.watchRadius === 2} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, watchRadius: event.target.checked ? 2 : undefined })} />捕捉配置範囲を2マスへ拡張</label>}
                {d.zeroBody && growthStageIndex === 1 && <label><input type="checkbox" checked={!!activeGrowthStage.overcomeZero} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, overcomeZero: event.target.checked, zeroRecovery: 0 })} />零体の寿命を克服 (+15)</label>}
                {d.eagleHunt && <label><input type="checkbox" checked={!!activeGrowthStage.eagleHunt} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, eagleHunt: event.target.checked })} />この段階で鷹狩を発動</label>}
                {d.demonContract && <label><input type="checkbox" checked={!!activeGrowthStage.demonContract} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, demonContract: event.target.checked })} />この段階で魔神との契約を発動</label>}
                {d.dogHunt && <label><input type="checkbox" checked={!!activeGrowthStage.dogHunt} onChange={(event) => writeGrowthStage(growthStageIndex, { ...activeGrowthStage, dogHunt: event.target.checked })} />この段階で犬猟を発動</label>}
                {d.patterns.map((pattern, index) => {
                  const unlock = activeGrowthStage.unlocks[index] ?? {};
                  const moveOnly = (pattern.usage ?? "both") === "move";
                  const effectiveRange = pattern.kind === "direction"
                    ? unlock.range ?? pattern.range
                    : 1;
                  const ranged =
                    pattern.kind === "direction" && effectiveRange !== 1;
                  return (
                    <fieldset className="growth-unlock" key={index}>
                      <legend>移動セット {index + 1} の解放</legend>
                      <label>
                        <input
                          type="checkbox"
                          disabled={!moveOnly || !!unlock.stationary}
                          checked={!!unlock.capture}
                          onChange={(event) =>
                            updateUnlock(index, {
                              capture: event.target.checked,
                            })
                          }
                        />
                        通常捕獲
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          disabled={pattern.kind === "chain" || !moveOnly || !!unlock.capture}
                          checked={!!unlock.stationary}
                          onChange={(event) =>
                            updateUnlock(index, {
                              stationary: event.target.checked,
                            })
                          }
                        />
                        静止捕獲
                      </label>
                      {pattern.kind === "direction" && (
                        <label>
                          成長後の距離
                          <select
                            aria-label={`移動セット${index + 1}の成長後距離`}
                            value={unlock.range ?? pattern.range}
                            onChange={(event) => {
                              const range = (event.target.value === "slide" ? "slide" : Number(event.target.value)) as Range;
                              updateUnlock(index, {
                                range,
                                ...(range === 1 ? { jumpAllies: 0, jumpEnemies: 0, cannon: false } : {}),
                              });
                            }}
                          >
                            {[1, 2, 3].filter((value) => typeof pattern.range === "number" && value >= pattern.range).map((value) => <option value={value} key={value}>{value}</option>)}
                            <option value="slide">スライド</option>
                          </select>
                        </label>
                      )}
                      {pattern.kind === "chain" && (
                        <label>
                          成長後の最大連鎖数
                          <select aria-label={`移動セット${index + 1}の成長後最大連鎖数`} value={unlock.maxChains ?? pattern.maxChains} onChange={(event) => updateUnlock(index, { maxChains: Number(event.target.value) as 2 | 3 | 4 })}>
                            {pattern.maxChains <= 2 && <option value="2">2連鎖</option>}
                            {pattern.maxChains <= 3 && <option value="3">3連鎖</option>}
                            <option value="4">4連鎖</option>
                          </select>
                        </label>
                      )}
                      {ranged && (
                        <>
                          <label>
                            成長後の味方飛び越し
                            <select
                              aria-label={`移動セット${index + 1}の成長後味方飛び越し`}
                              disabled={!!unlock.cannon}
                              value={unlock.jumpAllies ?? 0}
                              onChange={(event) =>
                                updateUnlock(index, {
                                  jumpAllies: Number(event.target.value) as
                                    | 0
                                    | 1
                                    | 2,
                                })
                              }
                            >
                              <option value="0">なし</option>
                              <option value="1">1枚</option>
                              <option value="2">2枚</option>
                            </select>
                          </label>
                          <label>
                            成長後の敵飛び越し
                            <select
                              aria-label={`移動セット${index + 1}の成長後敵飛び越し`}
                              disabled={!!unlock.cannon}
                              value={unlock.jumpEnemies ?? 0}
                              onChange={(event) =>
                                updateUnlock(index, {
                                  jumpEnemies: Number(event.target.value) as
                                    | 0
                                    | 1
                                    | 2,
                                })
                              }
                            >
                              <option value="0">なし</option>
                              <option value="1">1枚</option>
                              <option value="2">2枚</option>
                            </select>
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              disabled={
                                !!unlock.jumpAllies || !!unlock.jumpEnemies
                              }
                              checked={!!unlock.cannon}
                              onChange={(event) =>
                                updateUnlock(index, {
                                  cannon: event.target.checked,
                                })
                              }
                            />
                            追加キャノン捕獲
                          </label>
                        </>
                      )}
                      {pattern.kind === "leap" && (
                        <>
                          <p>成長後の固定跳躍点（同数までの再配置は追加ギャップなし）</p>
                          <LeapPicker
                            pattern={{ ...pattern, vectors: unlock.vectors ?? pattern.vectors }}
                            onToggle={(vector) => {
                              const vectors = unlock.vectors ?? pattern.vectors;
                              const selected = vectors.some((item) => item.dx === vector.dx && item.dy === vector.dy);
                              updateUnlock(index, {
                                vectors: selected
                                  ? vectors.filter((item) => item.dx !== vector.dx || item.dy !== vector.dy)
                                  : [...vectors, vector],
                              });
                            }}
                          />
                        </>
                      )}
                    </fieldset>
                  );
                })}
              </>
            )}
            {d.transformation && (
              <>
                <label>
                  条件カテゴリー
                  <select
                    aria-label="変身条件カテゴリー"
                    value={d.transformation.condition.kind}
                    onChange={(event) => {
                      const kind = event.target.value;
                      const condition: EvolutionCondition =
                        kind === "losses"
                          ? { kind, threshold: 2 }
                          : kind === "territory"
                            ? { kind, subject: "self", depth: 3 }
                            : kind === "evolutions"
                              ? { kind, side: "ally", threshold: 1 }
                              : kind === "nearbyEnemies"
                                ? {
                                    kind,
                                    center: "self",
                                    radius: 1,
                                    threshold: 1,
                                  }
                                : {
                                    kind: "captures",
                                    subject: "self",
                                    threshold: 1,
                                  };
                      setD({
                        ...d,
                        transformation: { ...d.transformation!, condition },
                      });
                    }}
                  >
                    <option value="captures">捕獲数</option>
                    <option value="losses">自陣営の損失数</option>
                    <option value="territory">敵陣到達</option>
                    <option value="evolutions">進化数</option>
                    <option value="nearbyEnemies">周辺の敵数</option>
                  </select>
                </label>
                <GrowthConditionFields
                  condition={d.transformation.condition}
                  onChange={(condition) =>
                    setD({
                      ...d,
                      transformation: { ...d.transformation!, condition },
                    })
                  }
                />
                <label><input type="checkbox" checked={!!d.transformation.localSwap} onChange={(event) => setD({ ...d, transformation: { ...d.transformation!, localSwap: event.target.checked } })} />変身後に近接交換 (+3)</label>
                <label><input type="checkbox" checked={!!d.transformation.globalSwap} onChange={(event) => setD({ ...d, transformation: { ...d.transformation!, globalSwap: event.target.checked } })} />変身後に全域交換・1回 (+5)</label>
                {!d.facility && <CommandEditor label="変身後の指揮" value={d.transformation.command ?? d.command} onChange={(command) => setD({ ...d, transformation: { ...d.transformation!, command } })} />}
                <label>
                  変身後名称
                  <input
                    aria-label="変身後名称"
                    maxLength={20}
                    value={d.transformation.name}
                    onChange={(event) =>
                      setD({
                        ...d,
                        transformation: {
                          ...d.transformation!,
                          name: event.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label>
                  変身後記号
                  <input
                    aria-label="変身後記号"
                    maxLength={2}
                    value={d.transformation.symbol}
                    onChange={(event) =>
                      setD({
                        ...d,
                        transformation: {
                          ...d.transformation!,
                          symbol: event.target.value.toUpperCase(),
                        },
                      })
                    }
                  />
                </label>
                <TransformationPatterns
                  patterns={d.transformation.patterns}
                  onChange={(patterns) =>
                    setD({
                      ...d,
                      transformation: { ...d.transformation!, patterns },
                    })
                  }
                />
                <p>変身後優遇：方向Range基本を軽減／固定跳躍は1点引き／連鎖はn−1計算／躍進は基本料なし</p>
              </>
            )}
            {d.summoning && (
              <>
                <label>発動方式<select aria-label="召喚方式" value={d.summoning.timing} onChange={(event) => setD({ ...d, summoning: { ...d.summoning!, timing: event.target.value as "summon" | "inherit" | "split", range: event.target.value === "summon" ? d.summoning!.range : "adjacent" } })}><option value="summon">通常召喚</option><option value="inherit">継承</option><option value="split">分裂</option></select></label>
                {d.summoning.timing === "summon" && <label>召喚範囲<select aria-label="召喚範囲" value={d.summoning.range} onChange={(event) => setD({ ...d, summoning: { ...d.summoning!, range: event.target.value as "adjacent" | "movement" } })}><option value="adjacent">周囲8マス</option><option value="movement">1回目の移動範囲 (+3)</option></select></label>}
                <GrowthConditionFields condition={d.summoning.condition} onChange={(condition) => setD({ ...d, summoning: { ...d.summoning!, condition } })} />
                <label>派生駒名称<input aria-label="派生駒名称" maxLength={20} value={d.summoning.name} onChange={(event) => setD({ ...d, summoning: { ...d.summoning!, name: event.target.value } })} /></label>
                <label>派生駒記号<input aria-label="派生駒記号" maxLength={2} value={d.summoning.symbol} onChange={(event) => setD({ ...d, summoning: { ...d.summoning!, symbol: event.target.value.toUpperCase() } })} /></label>
                <TransformationPatterns patterns={d.summoning.patterns} onChange={(patterns) => setD({ ...d, summoning: { ...d.summoning!, patterns } })} />
                {d.summoning.timing === "inherit" ? (
                  <p>暗躍・結界・道連れ・献身・封印は召喚元から自動継承します（追加料金なし）。</p>
                ) : (
                  <fieldset className="pattern-card">
                    <legend>派生駒の特殊能力（{d.summoning.timing === "split" ? "半額" : "全額"}）</legend>
                    {([
                      ["dark", "暗躍"],
                      ["barrier", "結界"],
                      ["deathbind", "道連れ"],
                      ["devotion", "献身"],
                      ["seal", "封印"],
                    ] as const).map(([key, name]) => (
                      <label key={key}><input aria-label={`派生駒の${name}`} type="checkbox" checked={!!d.summoning!.abilities?.[key]} onChange={(event) => setD({ ...d, summoning: { ...d.summoning!, abilities: { ...d.summoning!.abilities, [key]: event.target.checked } } })} />{name}</label>
                    ))}
                    <p>能力料金：+{summoningAbilityCost(d)}（召喚元の30点へ加算）</p>
                    <p>零体・Crown・進化・再生・契約能力は設定できません。</p>
                  </fieldset>
                )}
                <p>派生駒コスト上限：{summonLimit(d)}</p>
              </>
            )}
          </fieldset>
        </div>
        <div className="panel">
          <h3>
            コスト <strong className={n > 30 ? "danger" : ""}>{n}/30</strong>
          </h3>
          <details className="cost-guide">
            <summary>移動料金表・内訳</summary>
            <p>R1：1点／方向　|　R2以上：前3点・その他2点／方向</p>
            <p>Range基本：R1 +0 / R2 +2 / R3 +5 / Slide +10（最高Rangeのみ）</p>
            <p>Usage：R1は追加なし、R2以上は移動0・捕獲1・静止1・両方2</p>
            <p>Usage財布：上限20、評価値 R1=1 / R2=2 / R3=4 / Slide=6</p>
            <p>連鎖Usage：移動0 / 両方2×実連鎖数（同じUsage財布から支払い）</p>
            <p>躍進：基本5（Range基本と最大値共有）／方向2／セットごとに助走1なら+2・幅3なら+1／評価4・Usageは共通財布</p>
            <p>方向 {directionPricing.moveDirection} + Range {directionPricing.rangeBase} + Usage実課金 {directionPricing.usageCharge} = {directionPricing.total}</p>
            <p>財布残高 {directionPricing.usageWallet} / 20（評価値 {directionPricing.rangeEvaluation}、Usage {directionPricing.usage}）</p>
          </details>
          {d.growth && (
            <div>
              <p>成長前 {growthPricing.base}</p>
              {growthPricing.stages.map((stage) => (
                <p key={stage.level}>
                  段階{stage.level}：ギャップ {stage.gap} − 軽減 {stage.discount}
                  （難度{stage.difficulty}）＝負担 {stage.charge}
                </p>
              ))}
              <p>合計 {growthPricing.total}</p>
            </div>
          )}
          {d.transformation && (
            <p>
              変身前 {definitionCost(d)}／30・変身後{" "}
              {cost(transformedDefinition(d), true) + (d.transformation.localSwap ? 3 : 0) + (d.transformation.globalSwap ? 5 : 0)}/
              {transformationLimit(d)}
            </p>
          )}
          <Preview d={d} />
          {e.map((x) => (
            <p className="error" key={x}>
              {x}
            </p>
          ))}
          <button
            disabled={!canSave}
            onClick={() => {
              onSave(normalize(d));
              setD(blank());
            }}
          >
            {editing ? "変更を保存" : "保存"}
          </button>
          {editing && (
            <button onClick={() => setD(blank())}>編集をキャンセル</button>
          )}
          <p>
            {all.length}/{MAX_DEFINITIONS}種類
          </p>
        </div>
      </div>
      <div className="cards">
        {all.map((x) => (
          <article className="card" key={x.id}>
            <b>
              {x.symbol} {x.name}
            </b>
            <span>
              {definitionCost(x)}/30 {x.isCrown ? "♛王冠" : ""}{" "}
              {x.growth ? "成長あり" : ""}{" "}
              {x.transformation ? "変身あり" : ""}{" "}
              {usesLegacyJump(x) ? "旧コスト" : ""}
            </span>
            <button onClick={() => setD(editable(x))}>編集</button>
            <button onClick={() => onDelete(x.id)}>削除</button>
          </article>
        ))}
      </div>
    </section>
  );
}
function LeapPicker({
  pattern,
  onToggle,
}: {
  pattern: Extract<Definition["patterns"][number], { kind: "leap" }>;
  onToggle: (v: Vec) => void;
}) {
  const cells = Array.from({ length: 49 }, (_, i) => ({
    dy: Math.floor(i / 7) - 3,
    dx: (i % 7) - 3,
  }));
  return (
    <div className="leap-picker">
      {cells.map((v) => {
        const origin = v.dx === 0 && v.dy === 0;
        const selected = pattern.vectors.some(
          (x) => x.dx === v.dx && x.dy === v.dy,
        );
        return (
          <button
            type="button"
            aria-label={origin ? "駒の位置" : `跳躍 ${v.dx},${v.dy}`}
            className={origin ? "origin" : selected ? "active" : ""}
            disabled={origin}
            onClick={() => onToggle(v)}
            key={`${v.dx},${v.dy}`}
          >
            {origin ? "駒" : ""}
          </button>
        );
      })}
    </div>
  );
}
function Preview({ d }: { d: Definition }) {
  const cells = Array.from({ length: 49 }, (_, i) => ({
    row: Math.floor(i / 7) - 3,
    col: (i % 7) - 3,
  }));
  const targets = new Map<
    string,
    {
      move: boolean;
      capture: boolean;
      stationary: boolean;
      leap: boolean;
      initial: boolean;
      cannon: boolean;
    }
  >();
  for (const p of d.patterns)
    if (p.kind === "chain") {
      const seen = new Set<string>();
      const visit = (row: number, col: number, depth: number, previous?: Vec) => {
        if (depth >= p.maxChains) return;
        for (const v of p.vectors) {
          if (previous && v.dx === -previous.dx && v.dy === -previous.dy) continue;
          const nextRow = row + v.dy, nextCol = col + v.dx;
          if (Math.abs(nextRow) > 3 || Math.abs(nextCol) > 3) continue;
          const key = `${nextRow},${nextCol}`;
          const target = targets.get(key) ?? { move: false, capture: false, stationary: false, leap: false, initial: false, cannon: false };
          target.move = true;
          target.capture ||= (p.usage ?? "both") === "both";
          target.initial ||= !!p.initialOnly || !!p.evolvedInitialOnly;
          targets.set(key, target);
          const stateKey = `${nextRow},${nextCol},${depth + 1},${v.dx},${v.dy}`;
          if (!seen.has(stateKey)) { seen.add(stateKey); visit(nextRow, nextCol, depth + 1, v); }
        }
      };
      visit(0, 0, 0);
    } else if (p.kind === "advance") {
      const usage = p.usage ?? "both";
      for (const v of p.vectors) for (const offset of p.width === 3 ? [-1, 0, 1] : [0]) {
        const distance = p.runup + p.jump + offset;
        if (distance <= p.runup || Math.abs(v.dy * distance) > 3 || Math.abs(v.dx * distance) > 3) continue;
        const key = `${v.dy * distance},${v.dx * distance}`;
        const target = targets.get(key) ?? { move: false, capture: false, stationary: false, leap: false, initial: false, cannon: false };
        target.move ||= usage === "move" || usage === "both";
        target.capture ||= usage !== "move";
        target.stationary ||= usage === "stationary";
        target.leap = true;
        target.initial ||= !!p.initialOnly || !!p.evolvedInitialOnly;
        targets.set(key, target);
      }
    } else
    for (const v of p.vectors) {
      const max = p.kind === "leap" ? 1 : p.range === "slide" ? 3 : p.range;
      for (let n = 1; n <= max; n++) {
        const key = `${v.dy * n},${v.dx * n}`;
        const target = targets.get(key) ?? {
          move: false,
          capture: false,
          stationary: false,
          leap: false,
          initial: false,
          cannon: false,
        };
        const usage = p.usage ?? "both";
        target.move ||= usage !== "capture";
        target.capture ||= usage !== "move";
        target.stationary ||= usage === "stationary";
        target.leap ||= p.kind === "leap";
        target.initial ||= !!p.initialOnly;
        target.cannon ||= p.kind === "direction" && !!p.cannon;
        targets.set(key, target);
      }
    }
  return (
    <div className="preview">
      {cells.map((p, i) => {
        const origin = p.row === 0 && p.col === 0;
        const target = targets.get(`${p.row},${p.col}`);
        const mode = target
          ? target.move && target.capture
            ? "target-both"
            : target.move
              ? "target-move"
              : "target-capture"
          : "";
        return (
          <span
            className={`${origin ? "origin" : mode} ${target?.leap ? "fixed-leap" : ""} ${target?.initial ? "initial-only" : ""} ${target?.cannon ? "cannon-range" : ""} ${target?.stationary ? "stationary-capture" : ""}`}
            key={i}
          >
            {origin ? d.symbol || "駒" : ""}
          </span>
        );
      })}
    </div>
  );
}
const editorRoles: { role: Exclude<Role, "custom">; label: string }[] = [
  { role: "king", label: "KI King" },
  { role: "queen", label: "QU Queen" },
  { role: "rook", label: "RO Rook" },
  { role: "bishop", label: "BI Bishop" },
  { role: "knight", label: "KN Knight" },
  { role: "pawn", label: "PO Pawn" },
];
function PositionEditor({
  defs,
  draft,
  setDraft,
  resetFromSetup,
}: {
  defs: Definition[];
  draft: BoardDraft;
  setDraft: (draft: BoardDraft) => void;
  resetFromSetup: () => BoardDraft;
}) {
  const [tool, setTool] = useState("standard:pawn"),
    [color, setColor] = useState<Color>("white"),
    [moved, setMoved] = useState(false),
    [evolved, setEvolved] = useState(false),
    [erasing, setErasing] = useState(false),
    [previous, setPrevious] = useState<BoardDraft | null>(null);
  const replaceDraft = (next: BoardDraft) => {
    setPrevious(draft);
    setDraft(next);
  };
  const selectedPiece = (): DraftPiece => {
    const [kind, value] = tool.split(":");
    return kind === "custom"
      ? {
          color,
          role: "custom",
          definitionId: value,
          moved,
          evolved,
          growthStage: evolved && selectedCustom?.growth
            ? growthStages(selectedCustom.growth).length as 1 | 2
            : undefined,
          captures: 0,
          reachedEnemyDepth: 8,
        }
      : { color, role: value as Exclude<Role, "custom">, moved };
  };
  const selectedCustom = tool.startsWith("custom:")
    ? defs.find((definition) => definition.id === tool.slice(7))
    : undefined;
  return (
    <div className="position-editor">
      <div className="board editor-board" aria-label="局面編集盤">
        {draft.map((piece, index) => (
          <button
            type="button"
            aria-label={`局面 ${Math.floor(index / 8)},${index % 8}`}
            className={(Math.floor(index / 8) + index) % 2 ? "dark" : "light"}
            onClick={() => {
              const next = [...draft];
              next[index] = erasing ? null : selectedPiece();
              replaceDraft(next);
            }}
            key={index}
          >
            {piece && (
              <span className={piece.color}>
                {pieceText({ ...piece, id: `draft-${index}` }, defs)}
                {piece.moved && <small aria-label="移動済み">●</small>}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="formation-control position-tools">
        <label>
          配置する駒
          <select
            aria-label="局面に配置する駒"
            disabled={erasing}
            value={tool}
            onChange={(event) => {
              setTool(event.target.value);
              if (!event.target.value.startsWith("custom:")) setEvolved(false);
            }}
          >
            <optgroup label="標準駒">
              {editorRoles.map(({ role, label }) => (
                <option value={`standard:${role}`} key={role}>
                  {label}
                </option>
              ))}
            </optgroup>
            {!!defs.length && (
              <optgroup label="オリジナル駒">
                {defs.map((definition) => (
                  <option value={`custom:${definition.id}`} key={definition.id}>
                    {definition.symbol} {definition.name}
                    {definition.isCrown ? " Crown" : ""}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <label>
          陣営
          <select
            aria-label="配置する駒の陣営"
            disabled={erasing}
            value={color}
            onChange={(event) => setColor(event.target.value as Color)}
          >
            <option value="white">白</option>
            <option value="black">黒</option>
          </select>
        </label>
        <label className="inline-check">
          <input
            type="checkbox"
            disabled={erasing}
            checked={moved}
            onChange={(event) => setMoved(event.target.checked)}
          />
          移動済みとして配置
        </label>
        <label className="inline-check">
          <input
            type="checkbox"
            disabled={
              erasing ||
              (!selectedCustom?.growth && !selectedCustom?.transformation)
            }
            checked={
              evolved &&
              !!(selectedCustom?.growth || selectedCustom?.transformation)
            }
            onChange={(event) => setEvolved(event.target.checked)}
          />
          進化済み（成長は最終段階）として配置
        </label>
        <div className="position-tool-actions">
          <button
            type="button"
            className={erasing ? "active" : ""}
            aria-pressed={erasing}
            onClick={() => setErasing(!erasing)}
          >
            消しゴム
          </button>
          <button
            type="button"
            disabled={!previous}
            onClick={() => {
              if (!previous) return;
              const current = draft;
              setDraft(previous);
              setPrevious(current);
            }}
          >
            元に戻す
          </button>
        </div>
        <div className="position-tool-actions">
          <button type="button" onClick={() => replaceDraft(resetFromSetup())}>
            現在の編成から作成
          </button>
          <button type="button" onClick={() => replaceDraft(emptyBoardDraft())}>
            空盤面
          </button>
        </div>
        <p>盤面をタップすると、選択中の設定で配置・上書きします。</p>
        <p>●は移動済みです。初回限定能力やキャスリングへ影響します。</p>
      </div>
    </div>
  );
}
function SetupView({
  defs,
  setup,
  setSetup,
  preset,
  setPreset,
  mode: gameMode,
  setMode: setGameMode,
  difficulty,
  blackDifficulty,
  setDifficulty,
  setBlackDifficulty,
  start,
}: {
  defs: Definition[];
  setup: Setup;
  setSetup: (s: Setup) => void;
  preset: Preset;
  setPreset: (p: Preset) => void;
  mode: GameMode;
  setMode: (mode: GameMode) => void;
  difficulty: AIDifficulty;
  blackDifficulty: AIDifficulty;
  setDifficulty: (difficulty: AIDifficulty) => void;
  setBlackDifficulty: (difficulty: AIDifficulty) => void;
  start: (match?: Match) => void;
}) {
  const [selectedSlot, setSelectedSlot] = useState(0),
    [placementMode, setPlacementMode] = useState<PlacementMode>("formation"),
    [draft, setDraft] = useState<BoardDraft>(() =>
      boardDraftFromSetup(defs, setup, preset),
    ),
    [draftTurn, setDraftTurn] = useState<Color>("white");
  const formation = formationFromSetup(setup);
  const opponentFormation = [...formation];
  if (Object.prototype.hasOwnProperty.call(setup, "opponentQueen")) opponentFormation[3] = setup.opponentQueen ?? null;
  const layoutMode = formationMode(setup);
  const crowns = countCrowns(formation, defs);
  const opponentCrowns = countCrowns(opponentFormation, defs);
  const queenDefinition = defs.find((definition) => definition.id === formation[3]);
  const asymmetricQueenEnabled = !!(queenDefinition?.isCrown || queenDefinition?.growth && growthStages(queenDefinition.growth).some((stage) => stage.unlockCrown));
  const draftIssues = boardDraftErrors(draft, defs, preset);
  const issues =
    placementMode === "formation"
      ? [...formationErrors(formation, layoutMode, defs), ...(asymmetricQueenEnabled ? formationErrors(opponentFormation, layoutMode, defs).map((issue) => `黒：${issue}`) : [])]
      : draftIssues;
  const warnings =
    placementMode === "editor"
      ? boardDraftWarnings(draft, defs, preset, draftTurn)
      : [];
  const editorCrownCounts = (["white", "black"] as Color[]).map(
    (color) =>
      draft.filter(
        (piece) =>
          piece?.color === color &&
          piece.role === "custom" &&
          (() => {
            const definition = defs.find(
              (item) => item.id === piece.definitionId,
            );
            return definition?.isCrown || !!(definition?.growth && growthStages(definition.growth).some((stage) => stage.unlockCrown));
          })(),
      ).length,
  );
  const tooManyCrownsForAll =
    placementMode === "formation"
      ? crowns >= 2 || opponentCrowns >= 2
      : editorCrownCounts.some((count) => count >= 2);
  const files = "abcdefgh";
  const standardSymbols = ["RO", "KN", "BI", "QU", "KI", "BI", "KN", "RO"];
  const selectedId = formation[selectedSlot];
  const selectedDefinition = defs.find(
    (definition) => definition.id === selectedId,
  );
  const canPlace = (definition: Definition) => {
    if (layoutMode === "free") return true;
    const next = [...formation];
    next[selectedSlot] = definition.id;
    return !formationErrors(next, layoutMode, defs).length;
  };
  useEffect(() => {
    if (tooManyCrownsForAll && preset === "royal-all")
      setPreset("royal-any");
  }, [tooManyCrownsForAll, preset, setPreset]);
  return (
    <section>
      <h2>対局設定</h2>
      <div className="panel setup">
        <label>
          配置方法
          <select
            aria-label="配置方法"
            value={placementMode}
            onChange={(event) =>
              setPlacementMode(event.target.value as PlacementMode)
            }
          >
            <option value="formation">通常編成</option>
            <option value="editor">盤面編集</option>
          </select>
        </label>
        {gameMode === "ai-ai" && <label>黒AI難易度<select aria-label="観戦の黒AI難易度" value={blackDifficulty} onChange={(event) => setBlackDifficulty(event.target.value as AIDifficulty)}><option value="easy">EASY</option><option value="normal">NORMAL</option><option value="hard">HARD</option></select></label>}
        {placementMode === "formation" && (
          <label>
            配置モード
            <select
              value={layoutMode}
              onChange={(event) =>
                setSetup({
                  ...setup,
                  mode: event.target.value as FormationMode,
                  formation,
                })
              }
            >
              <option value="balanced">バランス配置</option>
              <option value="free">自由配置</option>
            </select>
          </label>
        )}
        <label>
          ルール
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as Preset)}
          >
            <option value="classic">クラシック拡張</option>
            <option value="royal-any">ロイヤルハント ANY</option>
            <option value="royal-all" disabled={tooManyCrownsForAll}>
              ロイヤルハント ALL
            </option>
          </select>
        </label>
        {tooManyCrownsForAll && (
          <p className="notice-inline">
            いずれかの陣営にCrownが2体以上いるためRoyal Hunt ALLは選択できません。
          </p>
        )}
        <label>
          対局モード
          <select
            value={gameMode}
            onChange={(event) => setGameMode(event.target.value as GameMode)}
          >
            <option value="local">ローカル2人対戦</option>
            <option value="ai">AI対戦（人間：白）</option>
            <option value="ai-ai">AI対AI観戦</option>
          </select>
        </label>
        <label>
          AI難易度
          <select
            disabled={gameMode === "local"}
            value={difficulty}
            onChange={(event) =>
              setDifficulty(event.target.value as AIDifficulty)
            }
          >
            <option value="easy">EASY</option>
            <option value="normal">NORMAL</option>
            <option value="hard">HARD</option>
          </select>
        </label>
        {placementMode === "editor" && (
          <label>
            手番
            <select
              aria-label="編集局面の手番"
              value={draftTurn}
              onChange={(event) => setDraftTurn(event.target.value as Color)}
            >
              <option value="white">白</option>
              <option value="black">黒</option>
            </select>
          </label>
        )}
        {placementMode === "formation" ? (
          <div className="formation-editor">
            <div className="formation-grid" aria-label="白の編成">
              {formation.map((definitionId, index) => {
                const definition = defs.find(
                  (item) => item.id === definitionId,
                );
                const symbol =
                  definition?.symbol ??
                  (index < 8 ? standardSymbols[index] : "PO");
                const square = `${files[index % 8]}${index < 8 ? 1 : 2}`;
                return (
                  <button
                    type="button"
                    className={selectedSlot === index ? "selected-slot" : ""}
                    disabled={index === KING_SLOT}
                    aria-label={`編成 ${square}`}
                    onClick={() => setSelectedSlot(index)}
                    key={index}
                  >
                    <span>{symbol}</span>
                    <small>{square}</small>
                  </button>
                );
              })}
            </div>
            <div className="formation-control">
              <h3>
                {files[selectedSlot % 8]}
                {selectedSlot < 8 ? 1 : 2} の駒
              </h3>
              <label>
                配置する駒
                <select
                  aria-label="配置する駒"
                  disabled={selectedSlot === KING_SLOT}
                  value={selectedId ?? ""}
                  onChange={(event) => {
                    const next = [...formation];
                    next[selectedSlot] = event.target.value || null;
                    const chosen = defs.find((definition) => definition.id === next[3]);
                    const crownQueen = !!(chosen?.isCrown || chosen?.growth && growthStages(chosen.growth).some((stage) => stage.unlockCrown));
                    setSetup({ ...setup, mode: layoutMode, formation: next, opponentQueen: crownQueen ? setup.opponentQueen : undefined });
                  }}
                >
                  <option value="">標準駒</option>
                  {defs.map((definition) => (
                    <option
                      value={definition.id}
                      disabled={!canPlace(definition)}
                      key={definition.id}
                    >
                      {definition.symbol} {definition.name} ({definitionCost(definition)})
                      {definition.isCrown ? " Crown" : ""}
                      {usesLegacyJump(definition) ? " 旧コスト" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {layoutMode === "free"
                  ? "King以外・コスト30まで配置可能"
                  : `この枠の上限：${slotLimit(selectedSlot)}`}
              </p>
              {selectedDefinition && (
                <p>
                  選択中：{selectedDefinition.symbol} {selectedDefinition.name}
                </p>
              )}
              <p>Crown：{crowns}体／陣営</p>
              {asymmetricQueenEnabled && selectedSlot === 3 && <label>黒Queen枠<select aria-label="黒Queen枠" value={Object.prototype.hasOwnProperty.call(setup, "opponentQueen") ? setup.opponentQueen ?? "__standard__" : "__mirror__"} onChange={(event) => setSetup({ ...setup, opponentQueen: event.target.value === "__mirror__" ? undefined : event.target.value === "__standard__" ? null : event.target.value })}><option value="__mirror__">白Queen枠をミラー</option><option value="__standard__">標準Queen</option>{defs.map((definition) => <option value={definition.id} key={definition.id}>{definition.symbol} {definition.name} ({definitionCost(definition)})</option>)}</select><small>白Queen枠とは別の駒・王冠を設定できます。</small></label>}
            </div>
          </div>
        ) : (
          <>
            <PositionEditor
              defs={defs}
              draft={draft}
              setDraft={setDraft}
              resetFromSetup={() => boardDraftFromSetup(defs, setup, preset)}
            />
            <p>
              Crown：白 {editorCrownCounts[0]}体／黒 {editorCrownCounts[1]}体
            </p>
          </>
        )}
        {issues.map((issue) => (
          <p className="error" key={issue}>
            {issue}
          </p>
        ))}
        {warnings.map((warning) => (
          <p className="warning" key={warning}>
            警告：{warning}
          </p>
        ))}
        <button
          disabled={!!issues.length}
          onClick={() =>
            start(
              placementMode === "editor"
                ? createMatchFromDraft(draft, defs, preset, draftTurn)
                : undefined,
            )
          }
        >
          対局開始
        </button>
      </div>
    </section>
  );
}
const orthogonal = directions.filter((v) => v.dx === 0 || v.dy === 0);
const diagonal = directions.filter((v) => v.dx !== 0 && v.dy !== 0);
function conditionDescription(condition: EvolutionCondition) {
  if (condition.kind === "captures")
    return `${condition.subject === "self" ? "この駒" : "自陣営"}が${condition.threshold}体捕獲`;
  if (condition.kind === "losses")
    return `自陣営が${condition.threshold}体捕獲される`;
  if (condition.kind === "territory")
    return `${condition.subject === "self" ? "この駒" : "King"}が敵陣奥から${condition.depth}列以内へ到達`;
  if (condition.kind === "evolutions")
    return `${condition.side === "ally" ? "味方" : "相手"}が${condition.threshold}体進化`;
  return `${condition.center === "self" ? "この駒" : "King"}の${condition.radius * 2 + 1}×${condition.radius * 2 + 1}以内に敵${condition.threshold}体`;
}
function evolutionProgress(piece: NonNullable<Match["board"][number]>, match: Match, definition: Definition) {
  const currentStage = piece.growthStage ?? (piece.evolved ? 1 : 0);
  const growth = definition.growth ? growthStages(definition.growth) : [];
  if (growth.length && currentStage >= growth.length) return `段階${currentStage}達成済み`;
  if (!growth.length && piece.evolved) return "達成済み";
  const condition = growth[currentStage]?.condition ?? definition.transformation!.condition,
    stats = match.stats?.[piece.color],
    enemyStats = match.stats?.[other(piece.color)];
  if (condition.kind === "captures")
    return `${condition.subject === "self" ? piece.captures ?? 0 : stats?.captures ?? 0}/${condition.threshold}`;
  if (condition.kind === "losses")
    return `${stats?.losses ?? 0}/${condition.threshold}`;
  if (condition.kind === "evolutions")
    return `${condition.side === "ally" ? stats?.evolutions ?? 0 : enemyStats?.evolutions ?? 0}/${condition.threshold}`;
  if (condition.kind === "territory") {
    const depth =
      condition.subject === "self"
        ? piece.reachedEnemyDepth ?? 8
        : stats?.kingDepth ?? 8;
    return depth <= condition.depth ? "達成待ち" : `あと${depth - condition.depth}列`;
  }
  return "手番終了時に判定";
}
const standardGuides: { key: string; label: string; definition: Definition }[] =
  [
    [
      "king",
      "キング",
      "KI",
      [{ kind: "direction", vectors: directions, range: 1, usage: "both" }],
    ],
    [
      "queen",
      "クイーン",
      "QU",
      [
        {
          kind: "direction",
          vectors: directions,
          range: "slide",
          usage: "both",
        },
      ],
    ],
    [
      "rook",
      "ルーク",
      "RO",
      [
        {
          kind: "direction",
          vectors: orthogonal,
          range: "slide",
          usage: "both",
        },
      ],
    ],
    [
      "bishop",
      "ビショップ",
      "BI",
      [{ kind: "direction", vectors: diagonal, range: "slide", usage: "both" }],
    ],
    [
      "knight",
      "ナイト",
      "KN",
      [{ kind: "leap", vectors: knightVectors, usage: "both" }],
    ],
    [
      "pawn",
      "ポーン",
      "PO",
      [
        {
          kind: "direction",
          vectors: [{ dx: 0, dy: -1 }],
          range: 1,
          usage: "move",
        },
        {
          kind: "direction",
          vectors: [
            { dx: -1, dy: -1 },
            { dx: 1, dy: -1 },
          ],
          range: 1,
          usage: "capture",
        },
      ],
    ],
  ].map(([key, label, symbol, patterns]) => ({
    key: `standard:${key as string}`,
    label: label as string,
    definition: {
      id: `standard:${key as string}`,
      name: label as string,
      symbol: symbol as string,
      patterns: patterns as Definition["patterns"],
      isCrown: false,
    },
  }));

function MovementViewer({
  defs,
  heading = true,
}: {
  defs: Definition[];
  heading?: boolean;
}) {
  const guides = [
    ...standardGuides,
    ...defs.map((definition) => ({
      key: definition.id,
      label: definition.name,
      definition,
    })),
  ];
  const [selected, setSelected] = useState(guides[0].key);
  const guide = guides.find((item) => item.key === selected) ?? guides[0];
  const [showGrowth, setShowGrowth] = useState(0);
  const shownDefinition =
    showGrowth && (guide.definition.growth || guide.definition.transformation || guide.definition.summoning)
      ? guide.definition.summoning
        ? summonedDefinition(guide.definition)
        : guide.definition.transformation
        ? transformedDefinition(guide.definition)
        : evolvedDefinition(guide.definition, showGrowth)
      : guide.definition;
  const custom = !guide.key.startsWith("standard:");
  const allyJump = shownDefinition.patterns.some(
    (p) => p.kind === "direction" && (p.jumpAllies || p.canJump),
  );
  const enemyJump = shownDefinition.patterns.some(
    (p) => p.kind === "direction" && (p.jumpEnemies || p.canJump),
  );
  const initialOnly = shownDefinition.patterns.some((p) => p.initialOnly);
  const cannon = shownDefinition.patterns.some(
    (p) => p.kind === "direction" && p.cannon,
  );
  const stationary = shownDefinition.patterns.some(
    (p) => (p.usage ?? "both") === "stationary",
  );
  const multiMove = shownDefinition.patterns.some((p) => p.phase === 2);
  return (
    <div className="movement-viewer">
      {heading && <h3>駒の移動方法</h3>}
      <label>
        駒
        <select
          aria-label="表示する駒"
          value={guide.key}
          onChange={(event) => setSelected(event.target.value)}
        >
          {guides.map((item) => (
            <option value={item.key} key={item.key}>
              {item.definition.symbol} {item.label}
            </option>
          ))}
        </select>
      </label>
      {(guide.definition.growth || guide.definition.transformation || guide.definition.summoning) && (
        <label>
          表示状態
          <select
            aria-label="成長前後の表示"
            value={showGrowth}
            onChange={(event) => setShowGrowth(Number(event.target.value))}
          >
            <option value={0}>進化前</option>
            {guide.definition.growth
              ? growthStages(guide.definition.growth).map((_, index) => <option value={index + 1} key={index}>成長段階{index + 1}</option>)
              : <option value={1}>{guide.definition.summoning ? "派生駒" : "進化後"}</option>}
          </select>
        </label>
      )}
      <Preview d={shownDefinition} />
      <div className="movement-legend">
        <span className="legend-both">移動・捕獲</span>
        <span className="legend-move">移動専用</span>
        <span className="legend-capture">捕獲専用</span>
        <span className="legend-leap">固定跳躍</span>
        <span className="legend-initial">初回限定</span>
        <span className="legend-cannon">キャノン</span>
      </div>
      <p>{custom ? `コスト ${definitionCost(guide.definition)}/30` : "標準駒"}</p>
      {shownDefinition.patterns.filter((pattern) => pattern.kind === "advance").map((pattern, index) => (
        <p key={`advance-${index}`}>
          躍進：{pattern.vectors.map((vector) => dirNames[directions.findIndex((direction) => direction.dx === vector.dx && direction.dy === vector.dy)]).join("・")} ／
          助走{pattern.runup} ／ 跳躍{pattern.jump} ／ 幅{pattern.width} ／
          {{ move: "移動専用", capture: "捕獲専用", stationary: "静止捕獲", both: "移動・捕獲" }[pattern.usage ?? "both"]}
        </p>
      ))}
      {guide.definition.isCrown && <p>♛ Crown</p>}
      {guide.definition.growth && (
        <p>
          {growthStages(guide.definition.growth).map((stage, index) => (
            <span key={index}>段階{index + 1}：{conditionDescription(stage.condition)}<br /></span>
          ))}
        </p>
      )}
      {guide.definition.transformation && (
        <p>
          変身条件：{conditionDescription(guide.definition.transformation.condition)}
          <br />
          変身後：{guide.definition.transformation.symbol}{" "}
          {guide.definition.transformation.name}
        </p>
      )}
      {guide.definition.summoning && (
        <p>
          召喚条件：{conditionDescription(guide.definition.summoning.condition)}
          <br />
          発動方式：{{ summon: "通常召喚", inherit: "継承", split: "分裂" }[guide.definition.summoning.timing]}
          <br />
          配置範囲：{guide.definition.summoning.range === "movement" ? "1回目の移動範囲" : "周囲8マス"}
          <br />
          派生駒：{guide.definition.summoning.symbol} {guide.definition.summoning.name}（上限{summonLimit(guide.definition)}）
        </p>
      )}
      {(allyJump || enemyJump) && (
        <p>
          飛び越し：
          {[allyJump && "味方", enemyJump && "敵"].filter(Boolean).join("・")}
        </p>
      )}
      {initialOnly && <p>初回限定：未移動時だけ使用可能</p>}
      {cannon && <p>キャノン：スクリーン1枚を越えた最初の敵を捕獲</p>}
      {stationary && <p>静止捕獲：対象だけを捕獲し、駒自身は移動しません。</p>}
      {multiMove && <p>複数回移動：1回目の後に任意で2回目を実行できます。</p>}
      {guide.key === "standard:pawn" && (
        <p>初回の2マス移動とアンパッサンは盤上ルールとして適用されます。</p>
      )}
    </div>
  );
}
function Game({
  match,
  setMatch,
  playMove,
  onSavePosition,
  onResetHistory,
  defs,
  mode,
  difficulty,
  blackDifficulty,
  onExit,
}: {
  match: Match;
  setMatch: (m: Match) => void;
  playMove: (before: Match, move: Move) => Match;
  onSavePosition: () => void;
  onResetHistory: () => void;
  defs: Definition[];
  mode: GameMode;
  difficulty: AIDifficulty;
  blackDifficulty: AIDifficulty;
  onExit: () => void;
}) {
  const [selected, setSelected] = useState<Pos | null>(null);
  const initialMatch = useRef(structuredClone(match));
  const [inspected, setInspected] = useState<Pos | null>(null);
  const [threatView, setThreatView] = useState<"off" | "turn" | "opponent">(
    "off",
  );
  const [pending, setPending] = useState<
    import("./domain/types").Move[] | null
  >(null);
  const [passChoice, setPassChoice] = useState<import("./domain/types").Move[] | null>(null);
  const [crownChoice, setCrownChoice] = useState<import("./domain/types").Move[] | null>(null);
  const [chainChoices, setChainChoices] = useState<import("./domain/types").Move[] | null>(null);
  const [chainDepth, setChainDepth] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [aiError, setAiError] = useState("");
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [candidate, setCandidate] = useState<{ match: Match; move: Move } | null>(null);
  const [previewResult, setPreviewResult] = useState<{ candidate: typeof candidate; result: MovePreview } | null>(null);
  const activeCandidate = previewEnabled && candidate?.match === match && !match.winner && !match.draw ? candidate : null;
  const preview = previewResult?.candidate === activeCandidate ? previewResult?.result : undefined;
  const proposeMove = (move: Move) => {
    if (previewEnabled) setCandidate({ match, move });
    else setMatch(playMove(match, move));
  };
  useEffect(() => {
    if (!activeCandidate) return;
    let worker: Worker;
    try {
      worker = new Worker(new URL("./domain/movePreview.worker.ts", import.meta.url), { type: "module" });
    } catch {
      setPreviewResult({ candidate: activeCandidate, result: { label: "評価できませんでした", reasons: [] } });
      return;
    }
    let active = true;
    const finish = (result: MovePreview) => {
      if (!active) return;
      active = false;
      window.clearTimeout(timeout);
      worker.terminate();
      setPreviewResult({ candidate: activeCandidate, result });
    };
    const timeout = window.setTimeout(() => finish({ label: "評価保留", reasons: ["時間内に反撃を確認できませんでした。"] }), 1200);
    worker.onmessage = (event: MessageEvent<MovePreview>) => finish(event.data);
    worker.onerror = () => finish({ label: "評価できませんでした", reasons: [] });
    worker.postMessage({ match: activeCandidate.match, move: activeCandidate.move, defs });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      worker.terminate();
    };
  }, [activeCandidate, defs]);
  const [paused, setPaused] = useState(false), [stepRequested, setStepRequested] = useState(false), [watchSpeed, setWatchSpeed] = useState<0 | 400 | 1000>(400);
  useEffect(() => {
    const aiTurn = (mode === "ai" && match.turn === "black") || mode === "ai-ai";
    if (!aiTurn || (mode === "ai-ai" && paused && !stepRequested)) return;
    if (match.pendingCommandPlans?.[0] && (mode === "ai-ai" || match.pendingCommandPlans[0].owner === "black")) {
      setMatch(placeCommandPlan(match, match.pendingCommandPlans[0].candidates[0]));
      return;
    }
    if (match.pendingSummon && (mode === "ai-ai" || match.pendingSummon.owner === "black")) {
      setMatch(placeSummon(match, chooseSummonPlacement(match, defs) ?? match.pendingSummon.candidates[0]));
      return;
    }
    if (match.pendingContract && (mode === "ai-ai" || match.pendingContract.owner === "black")) {
      setMatch(placeContract(match, match.pendingContract.candidates[0]));
      return;
    }
    if (match.pendingContract) return;
    if (match.pendingRebirth && match.pendingRebirth.owner === match.turn && (mode === "ai-ai" || match.pendingRebirth.owner === "black")) {
      setMatch(placeRebirth(match, match.pendingRebirth.candidates[0]));
      return;
    }
    if (match.winner || match.draw) return;
    if (match.history.length >= 200) { setMatch({ ...match, draw: true, message: "最大200手に到達したため引き分けです。" }); return; }
    const worker = new Worker(
      new URL("./domain/ai.worker.ts", import.meta.url),
      { type: "module" },
    );
    let active = true;
    setThinking(true);
    setAiError("");
    setSelected(null);
    worker.onmessage = (
      event: MessageEvent<{
        move?: import("./domain/types").Move | null;
        error?: string;
      }>,
    ) => {
      if (!active) return;
      setThinking(false);
      if (event.data.error) {
        setAiError(`AIエラー：${event.data.error}`);
        return;
      }
      const apply = () => {
        if (!active) return;
        setMatch(
          event.data.move
            ? playMove(match, event.data.move)
          : {
              ...match,
              draw: true,
              message: "AIに合法手がないため引き分けです。",
              },
        );
        setStepRequested(false);
      };
      if (mode === "ai-ai" && watchSpeed) window.setTimeout(apply, watchSpeed); else apply();
    };
    worker.onerror = () => {
      if (!active) return;
      setThinking(false);
      setAiError("AIエラー：思考処理を開始できませんでした。");
    };
    worker.postMessage({ match, defs, difficulty: mode === "ai-ai" && match.turn === "black" ? blackDifficulty : difficulty });
    return () => {
      active = false;
      worker.terminate();
    };
  }, [match, defs, mode, difficulty, blackDifficulty, setMatch, playMove, paused, stepRequested, watchSpeed]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || pending) return;
      setCandidate(null);
      setSelected(null);
      setInspected(null);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [pending]);
  const locked = !!passChoice || !!crownChoice || thinking || mode === "ai-ai" || (mode === "ai" && match.turn === "black" && match.pendingSummon?.owner !== "white" && match.pendingContract?.owner !== "white");
  const moves = selected ? legal(match, selected, defs) : [];
  const targets = new Set(
    match.pendingContract
      ? match.pendingContract.candidates.map((p) => `${p.row},${p.col}`)
      : match.pendingCommandPlans?.[0] && match.pendingCommandPlans[0].owner === match.turn
      ? match.pendingCommandPlans[0].candidates.map((p) => `${p.row},${p.col}`)
      : match.pendingSummon
      ? match.pendingSummon.candidates.map((p) => `${p.row},${p.col}`)
      : match.pendingRebirth && match.pendingRebirth.owner === match.turn
        ? match.pendingRebirth.candidates.map((p) => `${p.row},${p.col}`)
      : pending
      ? pending
          .filter((m) => m.next)
          .map((m) => `${m.next!.to.row},${m.next!.to.col}`)
      : chainChoices
      ? chainChoices.filter((m) => (m.chain?.length ?? 0) > chainDepth).map((m) => { const step = m.chain![chainDepth]; const target = m.crownAction === "prosperity-grand-march" ? step.from : step.to; return `${target.row},${target.col}`; })
      : moves.map((m) => `${m.to.row},${m.to.col}`),
  );
  const localSwapTargets = new Set(moves.filter((move) => move.swap === "local").map((move) => `${move.to.row},${move.to.col}`));
  const globalSwapTargets = new Set(moves.filter((move) => move.swap === "global").map((move) => `${move.to.row},${move.to.col}`));
  const flightAnchors = new Set(moves.filter((move) => move.transit).map((move) => `${move.to.row},${move.to.col}`));
  const interceptTargets = new Set(moves.filter((move) => move.facilityAction === "intercept").map((move) => `${move.to.row},${move.to.col}`));
  const crownActionTargets = new Set(moves.filter((move) => move.crownAction).map((move) => `${move.to.row},${move.to.col}`));
  const commandTargets = new Set(moves.filter((move) => move.commandAction).map((move) => `${move.to.row},${move.to.col}`));
  const interceptors = new Set(match.transportExposure?.options.map((option) => option.enemyId) ?? []);
  const inspectedMarks = new Map(
    (inspected ? inspectRange(match, inspected, defs) : []).map((mark) => [
      `${mark.to.row},${mark.to.col}`,
      mark,
    ]),
  );
  const inspectedPiece = inspected
    ? match.board[inspected.row * 8 + inspected.col]
    : null;
  const threatColor =
    threatView === "turn"
      ? match.turn
      : threatView === "opponent"
        ? other(match.turn)
        : null;
  const threatenedSquares = new Set<string>();
  if (threatColor && !inspected) {
    match.board.forEach((piece, index) => {
      if (piece?.color !== threatColor) return;
      inspectRange(match, { row: Math.floor(index / 8), col: index % 8 }, defs)
        .filter((mark) => mark.capture)
        .forEach((mark) =>
          threatenedSquares.add(`${mark.to.row},${mark.to.col}`),
        );
    });
  }
  const click = (p: Pos) => {
    setCandidate(null);
    const piece = match.board[idx(p)];
    if (match.pendingCommandPlans?.[0] && match.pendingCommandPlans[0].owner === match.turn) {
      if (match.pendingCommandPlans[0].candidates.some((candidate) => candidate.row === p.row && candidate.col === p.col)) setMatch(placeCommandPlan(match, p));
      return;
    }
    if (match.pendingContract) {
      if (match.pendingContract.candidates.some((candidate) => candidate.row === p.row && candidate.col === p.col)) setMatch(placeContract(match, p));
      return;
    }
    if (match.pendingSummon) {
      if (match.pendingSummon.candidates.some((candidate) => candidate.row === p.row && candidate.col === p.col)) setMatch(placeSummon(match, p));
      return;
    }
    if (match.pendingRebirth && match.pendingRebirth.owner === match.turn) {
      if (match.pendingRebirth.candidates.some((candidate) => candidate.row === p.row && candidate.col === p.col)) setMatch(placeRebirth(match, p));
      return;
    }
    if (chainChoices) {
      const next = chainChoices.filter((move) => { const step = move.chain?.[chainDepth]; const target = move.crownAction === "prosperity-grand-march" ? step?.from : step?.to; return target?.row === p.row && target.col === p.col; });
      if (next.length) { setChainChoices(next); setChainDepth(chainDepth + 1); return; }
      return;
    }
    if (!pending && inspected?.row === p.row && inspected.col === p.col) {
      setSelected(null);
      setInspected(null);
      return;
    }
    if (locked) {
      setInspected(piece ? p : null);
      return;
    }
    if (pending) {
      const action = pending.find(
        (move) => move.next?.to.row === p.row && move.next.to.col === p.col,
      );
      if (action) {
        proposeMove(action);
        setPending(null);
        setSelected(null);
        setInspected(null);
        return;
      }
      setPending(null);
    }
    if (selected) {
      const candidates = moves.filter(
        (m) => m.to.row === p.row && m.to.col === p.col,
      );
      if (candidates.length) {
        const crownActions = candidates.filter((move) => move.crownAction && move.crownAction !== "prosperity-grand-march");
        if (new Set(crownActions.map((move) => move.crownTargetIds?.[0])).size > 1) {
          setCrownChoice(crownActions);
          return;
        }
        // 通常手と同じ着地点でも、専用表示されたマスのクリックは迎撃として処理する。
        const interception = candidates.find((move) => move.facilityAction === "intercept");
        if (interception) {
          proposeMove(interception);
          setSelected(null);
          setInspected(null);
          return;
        }
        if (candidates.some((move) => move.chain)) {
          setChainChoices(candidates.filter((move) => move.chain));
          setChainDepth(1);
          return;
        }
        const continuation = candidates.filter((move) => move.next);
        if (continuation.length) {
          setPending(candidates);
          return;
        }
        const passCapture = candidates.find((move) => move.passCaptureAt);
        const passMove = candidates.find((move) => !move.passCaptureAt);
        if (passCapture && passMove) {
          setPassChoice([passCapture, passMove]);
          return;
        }
        proposeMove(candidates[0]);
        if (!previewEnabled) { setSelected(null); setInspected(null); }
        return;
      }
    }
    setSelected(piece?.color === match.turn ? p : null);
    setInspected(piece ? p : null);
  };
  return (
    <section>
      <div className="game-head">
        <div>
          <h2>対局</h2>
          <button onClick={onSavePosition}>この局面を保存</button>
          {mode !== "ai-ai" && <label><input type="checkbox" checked={previewEnabled}
            onChange={(event) => { setPreviewEnabled(event.target.checked); setCandidate(null); }} /> 戦況プレビュー</label>}
          {activeCandidate && (
            <div className="pass-choice">
              <div role="status">
                <strong>{preview?.label ?? "相手の次の一手を確認中…"}</strong>
                {preview?.reasons.map((reason, index) => <p key={index}>{reason}</p>)}
              </div>
              <button disabled={!preview} onClick={() => {
                setCandidate(null);
                setSelected(null);
                setInspected(null);
                setMatch(playMove(match, activeCandidate.move));
              }}>この手を指す</button>
              <button onClick={() => setCandidate(null)}>キャンセル</button>
            </div>
          )}
          <p>{aiError || (thinking ? "AI思考中…" : match.message)}</p>
          {pending && (
            <p>{pending.some((move) => move.transit) ? "飛翔の着地点を選んでください。中継地点の駒は捕獲しません。" : "2回目の移動先を選ぶか、「ここで手番終了」を選択してください。"}</p>
          )}
          {chainChoices && <p>連鎖移動：次の移動先を選ぶか、「ここで手番終了」を選択してください。</p>}
          {match.pendingContract && <p>{match.pendingContract.kind === "raptor" ? "鷲系" : match.pendingContract.kind === "crow" ? "鴉" : match.pendingContract.kind === "hound" ? "猟犬" : match.pendingContract.kind === "boar" ? "猪" : match.pendingContract.kind === "piglet" ? "うり坊" : "魔神"}の配置先を選んでください。</p>}
          {match.pendingSummon && <p>派生駒の配置先を選んでください（残り{match.pendingSummon.remaining}体）。</p>}
          {match.pendingRebirth && match.pendingRebirth.owner === match.turn && <p>再生する駒の配置先を選んでください。</p>}
          {match.pendingCommandPlans?.[0] && match.pendingCommandPlans[0].owner === match.turn && <p>計画行動の配置先を選んでください。配置後に通常手番を続けます。</p>}
          {passChoice && <div className="pass-choice"><span>通過した敵駒を捕獲しますか？</span> <button onClick={() => { proposeMove(passChoice.find((move) => move.passCaptureAt)!); setPassChoice(null); setSelected(null); setInspected(null); }}>捕獲する</button> <button onClick={() => { proposeMove(passChoice.find((move) => !move.passCaptureAt)!); setPassChoice(null); setSelected(null); setInspected(null); }}>移動のみ</button> <button onClick={() => setPassChoice(null)}>キャンセル</button></div>}
          {crownChoice && <div className="pass-choice"><span>王冠能力の対象を選んでください。</span>{crownChoice.map((move) => { const target = match.board.find((piece) => piece?.id === move.crownTargetIds?.[0]); return <button key={move.crownTargetIds?.[0]} onClick={() => { proposeMove(move); setCrownChoice(null); setSelected(null); setInspected(null); }}>{target ? pieceText(target, defs) : "対象"}</button>; })}<button onClick={() => setCrownChoice(null)}>キャンセル</button></div>}
        </div>
        <div className="range-controls">
          {mode === "ai-ai" && <>
            <button onClick={() => setPaused(!paused)}>{paused ? "再開" : "一時停止"}</button>
            <button disabled={!paused || thinking} onClick={() => setStepRequested(true)}>1手進める</button>
            <button onClick={() => { setPaused(true); setStepRequested(false); onResetHistory(); setMatch(structuredClone(initialMatch.current)); }}>最初から</button>
            <label>速度<select aria-label="観戦速度" value={watchSpeed} onChange={(event) => setWatchSpeed(Number(event.target.value) as 0 | 400 | 1000)}><option value="1000">低速</option><option value="400">標準</option><option value="0">高速</option></select></label>
          </>}
          <label>
            効き表示
            <select
              aria-label="効き表示"
              value={threatView}
              onChange={(event) => {
                setThreatView(event.target.value as typeof threatView);
                setInspected(null);
              }}
            >
              <option value="off">OFF</option>
              <option value="turn">手番側</option>
              <option value="opponent">相手側</option>
            </select>
          </label>
          <button onClick={onExit}>終了</button>
        </div>
      </div>
      <div className="game">
        <div className="board-shell">
          <div className="board">
            {match.board.map((piece, i) => {
              const p = { row: Math.floor(i / 8), col: i % 8 };
              const key = `${p.row},${p.col}`;
              const mark = inspectedMarks.get(key);
              const isInspectedPiece =
                inspected?.row === p.row && inspected.col === p.col;
              const isCapturablePiece = Boolean(
                piece &&
                  inspectedPiece &&
                  piece.color !== inspectedPiece.color &&
                  mark?.capture,
              );
              const pieceFocusClass =
                piece && inspected && !isInspectedPiece
                  ? isCapturablePiece
                    ? "inspection-capturable"
                    : "inspection-switchable"
                  : "";
              const facilityKind = piece?.role === "custom" && !piece.summoned ? defs.find((definition) => definition.id === piece.definitionId)?.facility?.kind : undefined;
              const isOutsideInspection = Boolean(
                inspected && !isInspectedPiece && !mark,
              );
              const rangeClass = mark
                ? mark.move && mark.capture
                  ? "range-both"
                  : mark.capture
                    ? mark.stationary
                      ? "range-stationary"
                      : "range-capture"
                    : "range-move"
                : "";
              return (
                <button
                  aria-label={`${p.row},${p.col}`}
                  className={`${(p.row + p.col) % 2 ? "dark" : "light"} ${isInspectedPiece ? "selected" : ""} ${targets.has(key) ? "move" : ""} ${commandTargets.has(key) ? "command-target" : ""} ${crownActionTargets.has(key) ? "crown-action-target" : ""} ${interceptTargets.has(key) ? "intercept-target" : ""} ${localSwapTargets.has(key) ? "local-swap" : ""} ${globalSwapTargets.has(key) ? "global-swap" : ""} ${flightAnchors.has(key) ? "flight-anchor" : ""} ${rangeClass} ${mark?.second ? "range-second" : ""} ${threatenedSquares.has(key) ? "threat" : ""} ${isOutsideInspection ? "inspection-muted" : ""}`}
                  onClick={() => click(p)}
                  aria-disabled={locked}
                  key={i}
                >
                  {piece && (
                    <span
                      className={`${piece.color} ${pieceFocusClass} ${piece.evolved ? "piece-evolved" : ""} ${interceptors.has(piece.id) ? "piece-intercept-ready" : ""} ${facilityKind ? `piece-facility piece-facility-${facilityKind}` : ""} ${piece.sealedUntil && (match.ply ?? 0) <= piece.sealedUntil ? "piece-sealed" : ""}`}
                    >
                      {pieceText(piece, defs)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {inspected && !pending && (
            <button
              className="clear-inspection floating-clear-inspection"
              onClick={() => {
                setSelected(null);
                setInspected(null);
              }}
            >
              選択解除
            </button>
          )}
        </div>
        <aside className="panel">
          <div className="range-legend" aria-label="範囲表示の凡例">
            <span className="legend-range-move">移動</span>
            <span className="legend-range-capture">捕獲</span>
            <span className="legend-range-both">移動・捕獲</span>
            <span className="legend-range-stationary">静止捕獲</span>
            <span className="legend-range-second">2回目を含む</span>
            <span className="legend-local-swap">近接交換</span>
            <span className="legend-global-swap">全域交換</span>
          </div>
          {inspectedPiece && inspectedPiece.role !== "custom" && (() => {
            const statuses: string[] = [];
            if (inspectedPiece.role === "raptor") statuses.push(`鷹狩・${inspectedPiece.eagleTraining === "hunting" ? "狩猟型" : inspectedPiece.eagleTraining === "support" ? "援護型" : "連携型"}`, inspectedPiece.eagleTraining === "hunting" ? "契約者周辺へ距離・色無視の移動捕獲" : inspectedPiece.eagleTraining === "support" ? "契約者と位置交換＋契約者周辺の同色マスへ静止捕獲" : "契約者と位置交換", "通常移動：同色マス12点への固定跳躍");
            if (inspectedPiece.role === "crow") statuses.push("鴉：8方向へ最大3マス移動・捕獲");
            if (inspectedPiece.role === "demon") statuses.push("魔神：周囲8マスへ最大2回移動・1手1捕獲", inspectedPiece.demonTurns === undefined ? "寿命なし" : `残り寿命 ${inspectedPiece.demonTurns}自手番`);
            if (inspectedPiece.role === "hound") statuses.push(`猟犬・${inspectedPiece.dogTraining === "hunting" ? "狩猟型" : inspectedPiece.dogTraining === "scouting" ? "索敵型" : "連携型"}`, "直交方向へ最大3連鎖。直前の逆方向には進めません。");
            if (inspectedPiece.role === "boar") statuses.push("猪：前後Slide・前斜め最大3マスの突進、捕獲後は1マス反動");
            if (inspectedPiece.role === "piglet") statuses.push("うり坊：前後最大2マス。紐付いた猪の死亡・2捕獲、または自身の捕獲で猪化");
            if (inspectedPiece.role === "hound") {
              const watches = (match.dogWatches ?? []).filter((item) => item.houndId === inspectedPiece.id);
              const tracks = (match.dogTracks ?? []).filter((item) => item.houndId === inspectedPiece.id);
              if (watches.length) statuses.push(`監視中：${watches.length}体（相手が移動すると追跡対象）`);
              if (tracks.length) statuses.push(`追跡対象：${tracks.length}体${tracks.some((item) => item.remaining) ? "（この手番まで）" : ""}`);
            }
            return statuses.length ? <div className="piece-status"><strong>{inspectedPiece.contractName ?? pieceText(inspectedPiece, defs)}</strong>{statuses.map((status) => <p key={status}>{status}</p>)}</div> : null;
          })()}
          {inspectedPiece && (() => {
            const definition = inspectedPiece.role === "custom"
              ? defs.find((item) => item.id === inspectedPiece.definitionId)
              : undefined;
            const sealed = !!inspectedPiece.sealedUntil && (match.ply ?? 0) <= inspectedPiece.sealedUntil;
            const statuses: string[] = [];
            if (definition?.zeroBody) {
              const stage = inspectedPiece.growthStage ?? (inspectedPiece.evolved ? 1 : 0);
              const overcome = !!(definition.growth && stage > 0 && growthStages(definition.growth)[stage - 1]?.overcomeZero);
              statuses.push(overcome ? "零体：寿命制限克服" : `零体：残り寿命 ${inspectedPiece.zeroTurns ?? 3}手番`);
            }
            if (sealed) statuses.push("封印中：特殊能力停止（この陣営の手番終了まで）");
            if (inspectedPiece.burnedUntil !== undefined && (match.ply ?? 0) <= inspectedPiece.burnedUntil) statuses.push("炎上中：次の所有者手番終了まで行動不能");
            if (inspectedPiece.exiledUntil !== undefined && (match.ply ?? 0) <= inspectedPiece.exiledUntil) statuses.push("追放中：行動・捕獲・常在能力停止、捕獲対象外");
            if (inspectedPiece.disruptedUntil !== undefined && (match.ply ?? 0) <= inspectedPiece.disruptedUntil) statuses.push("撹乱中：施設能力停止");
            const ownOrders = (match.commandOrders ?? []).filter((order) => order.commanderId === inspectedPiece.id || order.targetId === inspectedPiece.id);
            for (const order of ownOrders) statuses.push(`指揮予約：${order.command.kind === "burn" ? "炎上" : order.command.kind === "plan" ? "計画行動" : order.command.kind === "exile" ? "追放" : "撹乱"}（あと${order.remaining}自手番）`);
            if (definition?.facility) statuses.push(`施設：${definition.facility.kind === "fortress" ? "城塞" : definition.facility.kind === "watchtower" ? "見張り台" : "馬車"}（通常移動不可）`);
            const crownType = inspectedPiece.crownKind ?? (definition?.isCrown ? definition.crownType : definition?.growth && growthStages(definition.growth)[(inspectedPiece.growthStage ?? 0) - 1]?.crownType);
            if (crownType) statuses.push(`${crownType === "domination" ? "制圧の王冠・支持力" : crownType === "guardian" ? "守護の王冠・結束力" : "繁栄の王冠・繁栄力"}：${inspectedPiece.crownPower ?? 0}`);
            if (inspectedPiece.crownProtectedUntil !== undefined && (match.ply ?? 0) <= inspectedPiece.crownProtectedUntil) statuses.push("庇護中：この手番は捕獲されません");
            const facilityWatches = (match.facilityWatches ?? []).filter((item) => item.towerId === inspectedPiece.id);
            const facilityTargets = (match.facilityTargets ?? []).filter((item) => item.towerId === inspectedPiece.id);
            if (facilityWatches.length) statuses.push(`見張り台の監視中：${facilityWatches.length}体`);
            if (facilityTargets.length) statuses.push(`見張り台の捕捉対象：${facilityTargets.length}体`);
            if (match.transportExposure?.passengerId === inspectedPiece.id) statuses.push(`輸送迎撃の危険：${match.transportExposure.options.length}経路`);
            if (inspectedPiece.rebirthEnhanced) statuses.push("強化再生済み：再生後強化が有効");
            const tracked = (match.trackingTargets ?? []).filter((item) => item.trackerId === inspectedPiece.id);
            for (const item of tracked) {
              const target = match.board.find((piece) => piece?.id === item.targetId);
              if (target) statuses.push(`追跡対象：${pieceText(target, defs)}（残り${item.remaining}手）`);
            }
            const watched = (match.trackingWatches ?? []).filter((item) => item.trackerId === inspectedPiece.id);
            if (watched.length) statuses.push(`監視中：${watched.length}体`);
            const dogWatches = (match.dogWatches ?? []).filter((item) => item.ownerId === inspectedPiece.id);
            const dogTracks = (match.dogTracks ?? []).filter((item) => item.ownerId === inspectedPiece.id);
            if (dogWatches.length) statuses.push(`猟犬の監視中：${dogWatches.length}体`);
            if (dogTracks.length) statuses.push(`猟犬の${dogTracks.some((item) => item.shared) ? "共有済み追跡" : "追跡"}対象：${dogTracks.length}体`);
            for (const item of dogTracks) {
              const target = match.board.find((piece) => piece?.id === item.targetId);
              if (target) statuses.push(`猟犬対象：${pieceText(target, defs)}${item.shared ? "（共有済み）" : ""}`);
            }
            return statuses.length ? (
              <div className="piece-status"><strong>駒の状態</strong>{statuses.map((status) => <p key={status}>{status}</p>)}</div>
            ) : null;
          })()}
          {inspectedPiece?.role === "custom" && (() => {
            const definition = defs.find((item) => item.id === inspectedPiece.definitionId);
            const stage = inspectedPiece.growthStage ?? (inspectedPiece.evolved ? 1 : 0);
            const crownType = inspectedPiece.crownKind ?? (definition?.isCrown ? definition.crownType : definition?.growth && stage > 0 ? growthStages(definition.growth)[stage - 1]?.crownType : undefined);
            const sealed = !!inspectedPiece.sealedUntil && (match.ply ?? 0) <= inspectedPiece.sealedUntil;
            return crownType ? <CrownGuide type={crownType} power={inspectedPiece.crownPower ?? 0} sealed={sealed} /> : null;
          })()}
          {inspectedPiece?.role === "custom" &&
            (() => {
              const definition = defs.find(
                (item) => item.id === inspectedPiece.definitionId,
              );
              const evolution = definition?.growth ?? definition?.transformation;
              return evolution ? (
                <div className="growth-status">
                  <strong>
                    {definition?.growth
                      ? `成長段階${inspectedPiece.growthStage ?? (inspectedPiece.evolved ? 1 : 0)}/${growthStages(definition.growth).length}`
                      : inspectedPiece.evolved
                      ? definition?.transformation
                        ? "変身済み"
                        : "成長済み"
                      : definition?.transformation
                        ? "変身進捗"
                        : "成長進捗"}
                  </strong>
                  <p>{definition?.growth
                    ? growthStages(definition.growth).map((stage, index) => `段階${index + 1}: ${conditionDescription(stage.condition)}`).join(" / ")
                    : conditionDescription(evolution.condition)}</p>
                  <p>
                    進捗：{evolutionProgress(inspectedPiece, match, definition!)}
                  </p>
                </div>
              ) : null;
            })()}
          {pending && (
            <button
              onClick={() => {
                const stop = pending.find((move) => !move.next)!;
                proposeMove(stop);
                setPending(null);
                setSelected(null);
              }}
            >
              ここで手番終了
            </button>
          )}
          {chainChoices && chainChoices.some((move) => (move.chain?.length ?? 0) === chainDepth) && (
            <button onClick={() => { const move = chainChoices.find((item) => (item.chain?.length ?? 0) === chainDepth)!; proposeMove(move); setChainChoices(null); setChainDepth(0); setSelected(null); setInspected(null); }}>ここで手番終了</button>
          )}
          <details className="game-panel-section" open>
            <summary>
              <h3>駒の移動方法</h3>
            </summary>
            <MovementViewer defs={defs} heading={false} />
          </details>
          <details className="game-panel-section" open>
            <summary>
              <h3>手の履歴</h3>
            </summary>
            {match.history.length ? (
              <ol>
                {match.history.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ol>
            ) : (
              <p className="empty-history">まだ指し手はありません。</p>
            )}
          </details>
          <div className="match-actions">
            <button
              disabled={!!match.winner || match.draw || thinking}
              onClick={() =>
                setMatch({
                  ...match,
                  winner: match.turn === "white" ? "black" : "white",
                  message: "投了しました。",
                })
              }
            >
              投了
            </button>
            <button
              disabled={!!match.winner || match.draw || thinking}
              onClick={() =>
                setMatch({
                  ...match,
                  draw: true,
                  message: "合意により引き分けです。",
                })
              }
            >
              引き分け
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}

function SimulationView({ defs, setup, preset }: { defs: Definition[]; setup: Setup; preset: Preset }) {
  const [games, setGames] = useState(20), [whiteDifficulty, setWhiteDifficulty] = useState<AIDifficulty>("hard"), [blackDifficulty, setBlackDifficulty] = useState<AIDifficulty>("hard"), [thinkTimeMs, setThinkTimeMs] = useState<10 | 25 | 100>(25), [swapSides, setSwapSides] = useState(true), [maxPlies, setMaxPlies] = useState(200), [progress, setProgress] = useState(0), [running, setRunning] = useState(false), [results, setResults] = useState<SimulationResult[]>(() => { try { return loadSimulationResults(); } catch { return []; } }), [active, setActive] = useState<SimulationResult | null>(results[0] ?? null), [error, setError] = useState("");
  const workerRef = useMemo<{ current: Worker | null; partial: SimulationResult | null }>(() => ({ current: null, partial: null }), []);
  const start = () => {
    workerRef.current?.terminate(); workerRef.partial = null; setProgress(0); setRunning(true); setError("");
    const worker = new Worker(new URL("./domain/simulation.worker.ts", import.meta.url), { type: "module" }); workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<{ progress?: number; partial?: SimulationResult; result?: SimulationResult; error?: string }>) => {
      if (event.data.progress) setProgress(event.data.progress);
      if (event.data.partial) workerRef.partial = event.data.partial;
      if (event.data.error) { setError(event.data.error); setRunning(false); worker.terminate(); }
      if (event.data.result) { const saved = saveSimulationResult(event.data.result); setResults(saved); setActive(event.data.result); setRunning(false); worker.terminate(); }
    };
    worker.postMessage({ defs, setup, preset, options: { games, whiteDifficulty, blackDifficulty, thinkTimeMs, swapSides, maxPlies, seed: Date.now() & 0x7fffffff } });
  };
  const stop = () => { workerRef.current?.terminate(); workerRef.current = null; if (workerRef.partial) { const saved = saveSimulationResult(workerRef.partial); setResults(saved); setActive(workerRef.partial); } setRunning(false); };
  return <section><h2>AIバランスシミュレーション</h2><div className="panel simulation-controls">
    <label>対局数<select aria-label="対局数" value={games} onChange={(e) => setGames(Number(e.target.value))}><option value="10">10戦</option><option value="20">20戦</option><option value="50">50戦</option></select></label>
    <label>白AI<select aria-label="白AI難易度" value={whiteDifficulty} onChange={(e) => setWhiteDifficulty(e.target.value as AIDifficulty)}><option value="easy">EASY</option><option value="normal">NORMAL</option><option value="hard">HARD</option></select></label>
    <label>黒AI<select aria-label="黒AI難易度" value={blackDifficulty} onChange={(e) => setBlackDifficulty(e.target.value as AIDifficulty)}><option value="easy">EASY</option><option value="normal">NORMAL</option><option value="hard">HARD</option></select></label>
    <label>思考時間<select aria-label="AI思考時間" value={thinkTimeMs} onChange={(e) => setThinkTimeMs(Number(e.target.value) as 10 | 25 | 100)}><option value="10">高速（10ms）</option><option value="25">標準（25ms）</option><option value="100">精密（100ms）</option></select></label>
    <label>最大手数<input aria-label="最大手数" type="number" min="20" max="400" value={maxPlies} onChange={(e) => setMaxPlies(Number(e.target.value))} /></label>
    <label><input type="checkbox" checked={swapSides} onChange={(e) => setSwapSides(e.target.checked)} />後半戦で白黒AI設定を入れ替える</label>
    <button disabled={running} onClick={start}>開始</button><button disabled={!running} onClick={stop}>中断</button>
    {running && <p>進捗：{progress}/{games}</p>}{error && <p className="error">{error}</p>}
  </div>
  {!!results.length && <div className="simulation-history"><h3>直近の結果</h3>{results.map((result) => <span key={result.id}><button onClick={() => setActive(result)}>{new Date(result.createdAt).toLocaleString()}・{result.gamesCompleted}戦</button><button onClick={() => { const next = deleteSimulationResult(result.id); setResults(next); if (active?.id === result.id) setActive(next[0] ?? null); }}>削除</button></span>)}</div>}
  {active && <div className="panel simulation-result"><h3>集計結果</h3><p>白勝 {active.whiteWins}・黒勝 {active.blackWins}・引分 {active.draws}／平均手数 {active.gamesCompleted ? (active.games.reduce((sum, game) => sum + game.plies, 0) / active.gamesCompleted).toFixed(1) : "0"}／思考時間 {active.thinkTimeMs ?? 10}ms</p><div className="table-scroll"><table><thead><tr><th>駒</th><th>出場</th><th>生成</th><th>捕獲</th><th>被捕獲</th><th>生存率</th><th>チェック</th><th>メイト</th><th>進化</th><th>召喚</th></tr></thead><tbody>{active.pieces.map((stat) => <tr key={stat.key}><td>{stat.label}</td><td>{stat.appearances}</td><td>{stat.generated}</td><td>{stat.captures}</td><td>{stat.losses}</td><td>{stat.appearances + stat.generated ? `${Math.round(stat.survivors * 100 / (stat.appearances + stat.generated))}%` : "-"}</td><td>{stat.checks}</td><td>{stat.mates}</td><td>{stat.evolutions}</td><td>{stat.summons}</td></tr>)}</tbody></table></div><details><summary>対局一覧</summary><ol>{active.games.map((game, index) => <li key={index}>#{index + 1} {game.winner ? `${game.winner}勝` : "引分"}・{game.plies}手・{game.reason}・seed {game.seed}</li>)}</ol></details></div>}
  </section>;
}
export default function App() {
  const initial = useMemo(() => {
    try {
      return load();
    } catch {
      return null;
    }
  }, []);
  const suspendedInitial = useMemo(() => {
    try {
      return { data: loadMatch(), error: false };
    } catch {
      return { data: null, error: true };
    }
  }, []);
  const [defs, setDefs] = useState<Definition[]>(initial?.definitions ?? []),
    [setup, setSetup] = useState<Setup>(initial?.setup ?? emptySetup()),
    [preset, setPreset] = useState<Preset>(initial?.preset ?? "classic"),
    [mode, setMode] = useState<GameMode>("local"),
    [difficulty, setDifficulty] = useState<AIDifficulty>("normal"),
    [blackDifficulty, setBlackDifficulty] = useState<AIDifficulty>("normal"),
    [page, setPage] = useState<Page>("home"),
    [match, setMatch] = useState<Match | null>(null),
    [matchDefs, setMatchDefs] = useState<Definition[]>([]),
    [suspended, setSuspended] = useState<SuspendedMatchData | null>(
      suspendedInitial.data,
    ),
    [brokenSuspended, setBrokenSuspended] = useState(suspendedInitial.error),
    [notice, setNotice] = useState(
      suspendedInitial.error
        ? "中断データを読み込めません。削除して新しい対局を開始できます。"
        : "",
    ),
    [autoHandle, setAutoHandle] = useState<AutoImportHandle | null>(null),
    [autoPrompted, setAutoPrompted] = useState(false),
    [showAutoPrompt, setShowAutoPrompt] = useState(false);
  const data: SaveData = { version: 1, definitions: defs, setup, preset };
  const recentPositions = useRef<PositionHistoryEntry[]>([]);
  const [positions, setPositions] = useState<SavedPositions | null>(() => {
    try {
      return loadPositions();
    } catch {
      return null;
    }
  });
  const updatePositions = useCallback((update: (current: SavedPositions) => SavedPositions, message: string) => {
    try {
      const next = update(loadPositions());
      savePositions(next);
      setPositions(next);
      setNotice(message);
    } catch {
      setNotice("局面を保存・更新できませんでした。保存データやブラウザの空き容量を確認してください。");
    }
  }, []);
  const snapshot = useCallback((position: Match): SuspendedMatchData => ({
    version: 1,
    match: position,
    definitions: matchDefs,
    mode,
    difficulty,
    blackDifficulty,
    savedAt: new Date().toISOString(),
  }), [matchDefs, mode, difficulty, blackDifficulty]);
  const playMove = useCallback((before: Match, move: Move) => {
    let capturedCount = 0;
    let capturedValue = 0;
    const after = play(before, move, matchDefs, (pieces) => {
      for (const piece of pieces) {
        if (piece.color === before.turn) continue;
        capturedCount++;
        capturedValue += exchangeValue(piece, matchDefs);
      }
    });
    const next = [...recentPositions.current, { before, capturedCount, capturedValue }].slice(-5);
    recentPositions.current = next;
    if (mode === "ai" && before.turn === "black") {
      const position = recoveryPosition(next, after);
      if (position) {
        updatePositions((current) => ({ ...current, automatic: snapshot(position) }), "試し直せる局面を自動保存しました。");
      }
    }
    return after;
  }, [matchDefs, mode, snapshot, updatePositions]);
  const resumePosition = (saved: SuspendedMatchData) => {
    recentPositions.current = saved.recentPositions ?? [];
    setMatch(saved.match);
    setMatchDefs(saved.definitions);
    setMode(saved.mode);
    setDifficulty(saved.difficulty);
    setBlackDifficulty(saved.blackDifficulty ?? "normal");
    setNotice("");
    setPage("game");
  };
  useEffect(() => {
    if (!match || page !== "game") return;
    const saved = { ...snapshot(match), recentPositions: recentPositions.current };
    try {
      saveMatch(saved);
      setSuspended(saved);
    } catch {
      setNotice("対局の中断データを保存できませんでした。");
    }
  }, [match, page, snapshot]);
  const importFile = async (f: File) => {
    try {
      const d = parse(await f.text());
      setDefs(d.definitions);
      setSetup(d.setup);
      setPreset(d.preset);
      setNotice("読み込みました。");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "読み込みに失敗しました。");
    }
  };
  useEffect(() => {
    if (!supportsAutoImport()) return;
    getAutoImportHandle()
      .then((handle) => setAutoHandle(handle ?? null))
      .catch(() =>
        setNotice("自動読込ファイルの登録情報を確認できませんでした。"),
      );
  }, []);
  useEffect(() => {
    if (
      autoHandle &&
      !autoPrompted &&
      (page === "editor" || page === "setup")
    ) {
      setAutoPrompted(true);
      setShowAutoPrompt(true);
    }
  }, [autoHandle, autoPrompted, page]);
  const registerAutoImport = async () => {
    try {
      const handle = await chooseAutoImportFile();
      if (!handle) return;
      setAutoHandle(handle);
      setAutoPrompted(false);
      setNotice(`${handle.name} を自動読込ファイルに指定しました。`);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNotice(
        error instanceof Error
          ? error.message
          : "ファイルを指定できませんでした。",
      );
    }
  };
  const importRegisteredFile = async () => {
    if (!autoHandle) return;
    setShowAutoPrompt(false);
    try {
      await importFile(await readAutoImportFile(autoHandle));
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "自動読込に失敗しました。",
      );
    }
  };
  const unregisterAutoImport = async () => {
    setShowAutoPrompt(false);
    try {
      await clearAutoImportHandle();
      setAutoHandle(null);
      setNotice("自動読込ファイルの登録を解除しました。");
    } catch {
      setNotice("自動読込ファイルの登録解除に失敗しました。");
    }
  };
  return (
    <main>
      <header>
        <h1>Chess Forge</h1>
        <nav>
          <button onClick={() => setPage("home")}>ホーム</button>
          <button onClick={() => setPage("editor")}>駒を作る</button>
          <button onClick={() => setPage("setup")}>対局設定</button>
          <button onClick={() => setPage("simulation")}>AI統計</button>
        </nav>
      </header>
      {notice && <p className="notice">{notice}</p>}
      {page === "home" && (
        <section className="hero">
          <h2>30ポイントで、あなただけの駒を。</h2>
          <p>能力を組み合わせ、対称な軍でチェスを拡張します。</p>
          <div className="row">
            {suspended && (
              <button
                onClick={() => resumePosition(suspended)}
              >
                対局を再開
              </button>
            )}
            <button onClick={() => setPage("editor")}>駒を作る</button>
            <button onClick={() => setPage("setup")}>新しい対局</button>
            <button onClick={() => setPage("simulation")}>AIバランステスト</button>
            {(suspended || brokenSuspended) && (
              <button
                onClick={() => {
                  clearMatch();
                  setSuspended(null);
                  setBrokenSuspended(false);
                  setNotice("中断データを削除しました。");
                }}
              >
                {brokenSuspended
                  ? "壊れた中断データを削除"
                  : "中断データを削除"}
              </button>
            )}
            <button
              onClick={() => {
                save(data);
                setNotice("ブラウザへ保存しました。");
              }}
            >
              保存
            </button>
            <button onClick={() => download(data)}>JSON出力</button>
            {supportsAutoImport() && (
              <button onClick={registerAutoImport}>
                {autoHandle
                  ? "自動読込ファイルを変更"
                  : "自動読込ファイルを指定"}
              </button>
            )}
            <label className="file">
              JSON読込
              <input
                type="file"
                accept="application/json"
                onChange={(e) =>
                  e.target.files?.[0] && importFile(e.target.files[0])
                }
              />
            </label>
          </div>
          {!positions && <p>保存局面を読み込めませんでした。</p>}
          {positions && (positions.automatic || positions.manual.length > 0) && (
            <div>
              <h3>保存した局面</h3>
              {positions.automatic && (
                <button onClick={() => resumePosition(positions.automatic!)}>
                  自動保存から試し直す（{positions.automatic.match.history.length}手終了）
                </button>
              )}
              {positions.manual.map(({ id, data: saved }) => (
                <div className="row" key={id}>
                  <button onClick={() => resumePosition(saved)}>
                    {new Date(saved.savedAt).toLocaleString("ja-JP")} の保存局面（{saved.match.history.length}手終了）
                  </button>
                  <button onClick={() => updatePositions((current) => ({
                    ...current,
                    manual: current.manual.filter((entry) => entry.id !== id),
                  }), "保存局面を削除しました。")}>削除</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {page === "editor" && (
        <Editor
          all={defs}
          onSave={(d) =>
            setDefs(
              defs.some((x) => x.id === d.id)
                ? defs.map((x) => (x.id === d.id ? d : x))
                : [...defs, d],
            )
          }
          onDelete={(id) => {
            setDefs(defs.filter((d) => d.id !== id));
            setSetup({
              rook: setup.rook === id ? null : setup.rook,
              knight: setup.knight === id ? null : setup.knight,
              bishop: setup.bishop === id ? null : setup.bishop,
              queen: setup.queen === id ? null : setup.queen,
              opponentQueen: setup.opponentQueen === id ? undefined : setup.opponentQueen,
              mode: setup.mode,
              formation: setup.formation?.map((value) =>
                value === id ? null : value,
              ),
            });
          }}
        />
      )}{" "}
      {page === "setup" && (
        <SetupView
          defs={defs}
          setup={setup}
          setSetup={setSetup}
          preset={preset}
          setPreset={setPreset}
          mode={mode}
          setMode={setMode}
          difficulty={difficulty}
          blackDifficulty={blackDifficulty}
          setDifficulty={setDifficulty}
          setBlackDifficulty={setBlackDifficulty}
          start={(editedMatch) => {
            recentPositions.current = [];
            const snapshot = structuredClone(defs);
            const nextMatch = editedMatch ?? createMatch(snapshot, setup, preset);
            setMatchDefs(snapshot);
            setMatch(nextMatch);
            setPage("game");
          }}
        />
      )}
      {page === "game" && match && (
        <Game
          match={match}
          setMatch={setMatch}
          playMove={playMove}
          onResetHistory={() => { recentPositions.current = []; }}
          onSavePosition={() => updatePositions((current) => ({
            ...current,
            manual: [{ id: crypto.randomUUID(), data: snapshot(match) }, ...current.manual],
          }), "局面を保存しました。")}
          defs={matchDefs}
          mode={mode}
          difficulty={difficulty}
          blackDifficulty={blackDifficulty}
          onExit={() => setPage("setup")}
        />
      )}
      {page === "simulation" && <SimulationView defs={defs} setup={setup} preset={preset} />}
      {showAutoPrompt && autoHandle && (
        <div className="modal-backdrop" role="presentation">
          <section
            className="panel auto-import-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auto-import-title"
          >
            <h2 id="auto-import-title">駒セットの自動読込</h2>
            <p>{autoHandle.name} を読み込みますか？</p>
            <div className="row">
              <button autoFocus onClick={importRegisteredFile}>
                はい
              </button>
              <button onClick={() => setShowAutoPrompt(false)}>
                今回は読み込まない
              </button>
              <button onClick={unregisterAutoImport}>登録解除</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
