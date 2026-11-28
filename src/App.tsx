import { AeolusStage } from './components/AeolusStage';
import { ControlPanel } from './components/ControlPanel';
import { LockToggle } from './components/LockToggle';
import { useAeolus } from './hooks/useAeolus';
import { usePwaUpdate } from './pwa/usePwaUpdate';

const App = () => {
  const { refs, status, error, start, stringCount, isEditLocked, toggleEditLock, settings } =
    useAeolus();
  const pwa = usePwaUpdate();
  const isRunning = status === 'running';
  const hint =
    !isRunning || stringCount > 0
      ? null
      : isEditLocked
        ? '已鎖定，只能撥弦；解開左上角鎖頭才能建立琴弦'
        : '雙手捏合後拉開再放開，建立琴弦';

  return (
    <main className="relative h-[100dvh] w-full overflow-hidden bg-[#05070d] text-slate-100 select-none">
      <AeolusStage
        stageRef={refs.stageRef}
        canvasRef={refs.canvasRef}
        videoRef={refs.videoRef}
        status={status}
        error={error}
        onStart={start}
      />
      {hint && (
        <p className="pointer-events-none absolute inset-x-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-20 mx-auto w-fit rounded-full border border-white/10 bg-slate-950/60 px-4 py-2 text-center text-sm text-slate-200 backdrop-blur-md">
          {hint}
        </p>
      )}
      {isRunning && (
        <>
          <LockToggle locked={isEditLocked} onToggle={toggleEditLock} hidden={settings.isPanelOpen} />
          <ControlPanel settings={settings} pwa={pwa} />
        </>
      )}
      {/* 手勢游標圖層：位於所有介面之上，設定面板開啟時也看得到手指位置。 */}
      <div ref={refs.cursorLayerRef} className="pointer-events-none absolute inset-0 z-50" aria-hidden="true" />
    </main>
  );
};

export default App;
