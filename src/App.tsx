import { AeolusStage } from './components/AeolusStage';
import { ControlPanel } from './components/ControlPanel';
import { useAeolus } from './hooks/useAeolus';

const App = () => {
  const { refs, status, error, start, settings } = useAeolus();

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
      {status === 'running' && <ControlPanel settings={settings} />}
    </main>
  );
};

export default App;
