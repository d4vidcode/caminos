"use client";

import { useOverlayState } from "@heroui/react";
import type { RoutePlan } from "@/types/navigation";
import {
  formatDistance,
  formatDurationCompact,
} from "@/utils/format";
import { CheckIcon, FlagIcon } from "@/components/icons";
import { Button, Modal } from "@heroui/react";

interface ArrivalOverlayProps {
  route: RoutePlan;
  onFinish: () => void;
  onViewMap: () => void;
}

export function ArrivalOverlay({
  route,
  onFinish,
  onViewMap,
}: ArrivalOverlayProps) {
  const modalState = useOverlayState({ defaultOpen: true });

  return (
    <Modal state={modalState}>
      <Modal.Container size="lg" className="bg-transparent border-none shadow-none">
        <Modal.Dialog className="bg-transparent border-none shadow-none">
          <Modal.Header className="flex flex-col items-center text-center pb-0">
            <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-neon bg-neon/10 shadow-neon">
              <CheckIcon className="h-12 w-12 text-neon" />
            </div>
            <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.28em] text-neon">
              Navegación completada
            </p>
            <h2 id="arrival-title" className="mt-1 text-center text-[clamp(2.2rem,11vw,3.3rem)] font-black leading-none tracking-tight text-white">
              Has llegado
            </h2>
            <div className="mt-4 flex max-w-sm items-start gap-2.5 rounded-2xl border border-ink-line bg-ink-900/90 px-4 py-3">
              <FlagIcon className="mt-0.5 h-5 w-5 shrink-0 text-neon" />
              <p className="line-clamp-3 text-center text-sm font-bold leading-snug text-white/90 sm:text-left">
                {route.destinationLabel}
              </p>
            </div>
            <div className="mt-6 grid w-full max-w-sm grid-cols-2 gap-3">
              <div className="rounded-2xl border border-ink-line bg-ink-900 p-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                  Recorrido
                </p>
                <p className="mt-1 text-xl font-black text-white">
                  {formatDistance(route.distanceMeters)}
                </p>
              </div>
              <div className="rounded-2xl border border-ink-line bg-ink-900 p-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
                  Tiempo estimado
                </p>
                <p className="mt-1 text-xl font-black text-white">
                  {formatDurationCompact(route.durationSeconds)}
                </p>
              </div>
            </div>
          </Modal.Header>
          <Modal.Footer className="flex flex-col gap-2 justify-center w-full max-w-sm">
            <Button
              type="button"
              autoFocus
              onPress={() => {
                onFinish();
                modalState.close();
              }}
              variant="primary"
              size="lg"
              className="min-h-[60px] w-full rounded-2xl px-5 text-lg font-black shadow-neon"
            >
              Finalizar
            </Button>
            <Button
              type="button"
              onPress={() => {
                onViewMap();
                modalState.close();
              }}
              variant="outline"
              size="lg"
              className="min-h-[48px] w-full rounded-2xl border border-ink-line text-sm font-bold"
            >
              Ver el mapa
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal>
  );
}
