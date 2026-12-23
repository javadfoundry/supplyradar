"use client";

import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import Link from "next/link";
import { type ReactNode, startTransition, useEffect, useState } from "react";
import { ActionForm } from "@/components/auth/action-form";
import { Select } from "@/components/ui/select";
import { formatNumber, t } from "@/i18n";
import { cn } from "@/lib/utils";

interface Stage {
  id: string;
  name: string;
  color: string;
}
interface Card {
  id: string;
  stageId: string;
  supplierId: string;
  name: string;
  doNotContact: boolean;
}
type State = { error?: string };

/**
 * Left/right jump to the neighbouring column. Positions are read from the screen, so the arrows
 * follow what the user sees in right-to-left layout.
 */
const columnJump: KeyboardCoordinateGetter = (event, { context }) => {
  const step = event.code === "ArrowLeft" ? -1 : event.code === "ArrowRight" ? 1 : 0;
  const { collisionRect, droppableRects } = context;
  if (!step || !collisionRect) return undefined;
  event.preventDefault();
  const columns = [...droppableRects.values()].sort((a, b) => a.left - b.left);
  const center = collisionRect.left + collisionRect.width / 2;
  const distance = (i: number) => {
    const c = columns[i];
    return c ? Math.abs(c.left + c.width / 2 - center) : Number.POSITIVE_INFINITY;
  };
  let current = 0;
  for (let i = 1; i < columns.length; i++) if (distance(i) < distance(current)) current = i;
  const target = columns[current + step];
  return target ? { x: target.left + 4, y: target.top + 40 } : undefined;
};

/** Stage colors are stored as names; written out so Tailwind includes the classes. */
const DOT: Record<string, string> = {
  slate: "bg-slate-500",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  violet: "bg-violet-500",
  emerald: "bg-emerald-500",
  rose: "bg-rose-500",
};

/**
 * With a pointer, drop into the column under it, not the one the card overlaps most (the handle
 * sits at the card's edge). The keyboard has no pointer, so it falls back to the card.
 */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

export function Board({
  stages,
  cards,
  canMove,
  move,
  remove,
}: {
  stages: Stage[];
  cards: Card[];
  canMove: boolean;
  move: (input: { id: string; stageId: string }) => Promise<State>;
  remove: (state: State, data: FormData) => Promise<State>;
}) {
  const [shown, setShown] = useState(cards);
  const [error, setError] = useState<string>();
  // Dragging works only once React has attached; say so for assistive tools and tests.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const cardName = (id: string | number) => shown.find((c) => c.id === id)?.name ?? "";
  const stageName = (id: string | number | undefined) =>
    stages.find((s) => s.id === id)?.name ?? "";
  useEffect(() => setShown(cards), [cards]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnJump }),
  );

  /** Optimistic: show the move at once, undo it if the server refuses. */
  function moveCard(id: string, stageId: string) {
    const before = shown.find((c) => c.id === id)?.stageId;
    if (!before || before === stageId) return;
    const put = (to: string) =>
      setShown((all) => all.map((c) => (c.id === id ? { ...c, stageId: to } : c)));
    put(stageId);
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await move({ id, stageId });
        if (result.error) {
          put(before);
          setError(result.error);
        }
      } catch {
        put(before);
        setError(t("pipeline.moveFailed"));
      }
    });
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) moveCard(String(active.id), String(over.id));
  };

  return (
    <div className="space-y-2" data-testid="board" data-ready={ready}>
      {canMove ? <p className="text-xs text-muted-foreground">{t("pipeline.dragHelp")}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DndContext
        id="pipeline"
        sensors={sensors}
        collisionDetection={underPointer}
        onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: { draggable: t("pipeline.dragHelp") },
          announcements: {
            onDragStart: ({ active }) => t("pipeline.picked", { name: cardName(active.id) }),
            onDragOver: ({ over }) =>
              over ? t("pipeline.over", { stage: stageName(over.id) }) : undefined,
            onDragEnd: ({ active, over }) =>
              over
                ? t("pipeline.dropped", { name: cardName(active.id), stage: stageName(over.id) })
                : t("pipeline.cancelled"),
            onDragCancel: () => t("pipeline.cancelled"),
          },
        }}
      >
        <div className="flex gap-3 overflow-x-auto pb-2">
          {stages.map((stage) => {
            const inStage = shown.filter((c) => c.stageId === stage.id);
            return (
              <Column key={stage.id} stage={stage} count={inStage.length}>
                {inStage.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("pipeline.empty")}</p>
                ) : null}
                {inStage.map((card) => (
                  <CardView key={card.id} card={card} canMove={canMove}>
                    {canMove ? (
                      <>
                        <Select
                          aria-label={t("pipeline.moveTo")}
                          value={card.stageId}
                          onChange={(e) => moveCard(card.id, e.target.value)}
                          className="h-7 text-xs"
                        >
                          {stages.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </Select>
                        <ActionForm
                          action={remove}
                          submitLabel={t("pipeline.remove")}
                          variant="outline"
                          inline
                        >
                          <input type="hidden" name="id" value={card.id} />
                        </ActionForm>
                      </>
                    ) : null}
                  </CardView>
                ))}
              </Column>
            );
          })}
        </div>
      </DndContext>
    </div>
  );
}

function Column({ stage, count, children }: { stage: Stage; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section
      ref={setNodeRef}
      data-testid="stage"
      aria-label={stage.name}
      className={cn(
        "w-56 shrink-0 space-y-2 rounded-lg border bg-muted p-2",
        isOver && "bg-accent",
      )}
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className={cn("size-2 rounded-full", DOT[stage.color])} aria-hidden />
        <span className="flex-1">{stage.name}</span>
        <span className="text-xs text-muted-foreground">{formatNumber(count)}</span>
      </h3>
      {children}
    </section>
  );
}

function CardView({
  card,
  canMove,
  children,
}: {
  card: Card;
  canMove: boolean;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useDraggable({ id: card.id, disabled: !canMove });
  return (
    <article
      ref={setNodeRef}
      data-testid="card"
      style={
        transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
      }
      className={cn(
        "space-y-2 rounded-md border bg-card p-2 text-sm",
        isDragging && "relative z-10 shadow-lg",
      )}
    >
      <div className="flex items-center gap-1">
        {canMove ? (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t("pipeline.drag", { name: card.name })}
            className="cursor-grab touch-none text-muted-foreground"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        ) : null}
        <Link href={`/suppliers/${card.supplierId}`} className="flex-1 text-primary underline">
          {card.name}
        </Link>
      </div>
      {card.doNotContact ? (
        <p className="text-xs font-semibold text-destructive">{t("suppliers.dnc")}</p>
      ) : null}
      {children}
    </article>
  );
}
