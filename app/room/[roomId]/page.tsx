'use client';

/* eslint-disable react-hooks/exhaustive-deps */
import { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import PatientOnboardingFlow from '@/components/patient/PatientOnboardingFlow';
import { RemoteVideo } from '@/components/session/RemoteVideo';
import { WebRTCSafetyBoundary } from '@/components/WebRTCSafetyBoundary';
import { usePatientVideoSession } from '@/hooks/usePatientVideoSession';
// import { BlurTestComponent } from './BlurTestComponent';

type GateState = 'loading' | 'too_early' | 'expired' | 'onboarding' | 'media_connected';
type OnboardingStep = 'name' | 'consent' | 'camera' | 'geo' | 'copay';

interface AppointmentData {
  id: string;
  patientName: string;
  patientEmail: string;
  startsAt: string;
  endsAt: string;
  paymentAmount: number | null;
  paymentStatus: string;
  consentSigned: boolean;
  geoVerified: boolean;
  cameraPermitted: boolean;
  roomId: string;
  provider: {
    name: string;
    credentials: string;
    specialty: string;
    licensed_states: string[];
  };
}

interface ShellProps {
  children: React.ReactNode;
  providerName?: string;
}

function Shell({ children, providerName }: ShellProps) {
  return (
    <div className="min-h-screen bg-[#edf1f7] flex items-center justify-center p-4">
      <div className="w-full max-w-[440px] border border-[rgba(0,80,40,0.18)] bg-[#F5F0E8]">
        <div className="px-5 py-3 border-b border-[rgba(0,80,40,0.18)] flex items-center gap-3">
          <span className="border border-[rgba(0,80,40,0.30)] px-2 py-0.5 text-[#007A40] text-xs font-bold">IR</span>
          <span className="text-sm tracking-widest uppercase text-[#1A2E1A]">InstaRoom</span>
          {providerName && (
            <span className="ml-auto text-[10px] text-[#7A9A7A] tracking-widest uppercase">{providerName}</span>
          )}
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export default function PatientGatePage() {
  const params = useParams();
  const roomId = params.roomId as string;

  const [step, setStep] = useState<GateState>('loading');
  const [currentstep, setCurrentStep] = useState<OnboardingStep>('name');
  const [appointment, setAppointment] = useState<AppointmentData | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  // A quick helper to determine if the current browser supports your native pipeline
  const isInsertableStreamsSupported = 
    typeof window !== 'undefined' &&
    typeof (window as any).MediaStreamTrackProcessor !== 'undefined' &&
    typeof (window as any).MediaStreamTrackGenerator !== 'undefined';

  const isBlurActiveRef = useRef(false);

  // Consume the clean Media Tunnel hook context
  const {
    enableBlur: onEnableBlur,
    disableBlur: onDisableBlur,
    status: sessionStatus,
    localStream,
    remoteStream,
    error: sessionError,
    localVideoRef,
    remoteVideoRef,
    warmupSession,
    endSession
  } = usePatientVideoSession(roomId);

  // Fetch Session Meta Entry
  const fetchAppointment = async () => {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/appointments/room/${roomId}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      if (data.status === 'too_early') {
        setStep('too_early');
        return;
      }
      if (data.status === 'expired') {
        setStep('expired');
        return;
      }

      setAppointment(data.appointment);
      setStep('onboarding');
    } catch (err: any) {
      setPageError(err.message);
    }
  };

  useEffect(() => {

    if (!appointment) return;
    
    console.log('Appointment data loaded:', appointment);
    const { consentSigned, cameraPermitted, geoVerified, paymentAmount, paymentStatus } = appointment;
    
    const onboardingFinished = 
          consentSigned && 
          geoVerified && 
          (paymentAmount === null || paymentStatus === 'paid');
    
    console.log('Onboarding finished:', onboardingFinished);
    // On load check what's already completed
    if (onboardingFinished) {
      setStep('media_connected'); // skip straight to waiting
    } else {
      setStep('onboarding');
      if (consentSigned && cameraPermitted && geoVerified && (paymentAmount !== null || paymentStatus === 'unpaid')) {
        setCurrentStep('copay');
      } else if (consentSigned && cameraPermitted ) {
        setCurrentStep('geo');
      } else if (consentSigned) {
        setCurrentStep('camera');
      } else {
        setCurrentStep('consent');
      }
    } 
  }, [appointment]);
  
  useEffect(() => {
  if (remoteStream && remoteVideoRef.current) {
    remoteVideoRef.current.srcObject = remoteStream;
  }
  }, [remoteStream, remoteVideoRef]);
  

  useEffect(() => {
    if (step === 'media_connected') {
      // Both the DOM state and the blur selection are guaranteed to be ready here!
      warmupSession(); 
    }
  }, [step]); // Triggers safely when both conditions align

  // 3. The data fetch hook
  useEffect(() => {
    if (roomId) {
      fetchAppointment();
    }
  }, [roomId]);


  /**
   * Toggle the background blur state for the local video track.
   * This function ensures that the reference to the button is captured before any asynchronous operations,
   * preventing issues with stale closures.
   */
  const handleBlurToggle = async () => {
    try {
      const nextBlurState = !isBlurActiveRef.current;

      if (!isBlurActiveRef.current) {
        await onEnableBlur({ blurRadius: 20, fps: 24, modelSelection: 1 });
      } else {
        await onDisableBlur();
      }
      
      isBlurActiveRef.current = nextBlurState;
    } catch (err) {
      console.error('[BlurToggle] Failed to switch video track state:', err);
    }
  };

  // 4. The onboarding handler
  const handleOnboardingComplete = async (blurSelection?: boolean) => {
    // Set both states in the same cycle so they batch cleanly on the next render
    // setBlurEnabled(blurSelection);
    setStep('media_connected');
  };

  // Compile active error contexts cleanly
  const activeError = pageError || sessionError;

  if (activeError) {
    return (
      <Shell providerName={appointment?.provider.name}>
        <div className="text-[11px] text-[#CC2200] font-mono">// error: {activeError}</div>
      </Shell>
    );
  }

  if (step === 'loading') {
    return (
      <Shell providerName={appointment?.provider.name}>
        <p className="text-[11px] text-[#7A9A7A] tracking-widest">loading session...</p>
      </Shell>
    );
  }

  if (step === 'too_early') {
    return (
      <Shell providerName={appointment?.provider.name}>
        <div className="text-[10px] text-[#7A9A7A] tracking-widest uppercase mb-2">// session not started</div>
        <div className="text-lg font-semibold text-[#1A2E1A] mb-2">You&apos;re a bit early</div>
        <p className="text-sm text-[#3D5C3D] font-mono">
          This link becomes active 10 minutes before your appointment. Check back soon.
        </p>
      </Shell>
    );
  }

  if (step === 'expired') {
    return (
      <Shell providerName={appointment?.provider.name}>
        <div className="text-[10px] text-[#7A9A7A] tracking-widest uppercase mb-2">// session ended</div>
        <div className="text-lg font-semibold text-[#1A2E1A] mb-2">This session has ended</div>
        <p className="text-sm text-[#3D5C3D] font-mono">Please contact your provider for a new appointment link.</p>
      </Shell>
    );
  }

  if (step === 'onboarding') {
    return (
      <PatientOnboardingFlow
        appointment={appointment}
        onComplete={handleOnboardingComplete}
        onError={(msg) => setPageError(msg)}
        currentStep={currentstep} // Pass the current step to the onboarding flow
      />
    );
  }

  // Persistent Media Layout Stack (Prevents DOM unmount/re-mount deadlocks)
  return (
    <div className="fixed inset-0 bg-[#0C100C] flex flex-col">
      
      <div className="h-[44px] flex-shrink-0 flex items-center justify-between px-6 border-b border-[rgba(0,255,140,0.12)]">
        <div className="flex items-center gap-3">
          <span className={`w-1.5 h-1.5 rounded-full ${sessionStatus === 'active' ? 'bg-[#00FF8C]' : 'bg-[#7A9A7A]'} animate-pulse`} />
          <span className="text-xs tracking-widest text-[#E8F5E8] uppercase">{appointment?.provider.name}</span>
        </div>
        {sessionStatus !== 'active' && (
          <span className="text-[10px] font-mono tracking-widest text-[#7A9A7A] uppercase">
            {sessionStatus === 'warmup' ? 'Initializing hardware processing shaders...' : 'Sitting in secure lobby...'}
          </span>
        )}
      </div>

      
      {/* Guard the incoming provider track */}
      <WebRTCSafetyBoundary>
        <RemoteVideo
          stream={remoteStream}
          status={sessionStatus}
          waitingText="Waiting on provider to start the session."
          fit="auto"
        />
      </WebRTCSafetyBoundary>


      {/* Local Feed Pipeline Display Picture-in-Picture (Always Mounted), bottom right inside the remote card */}
      <div className="absolute bottom-[108px] right-11 w-[240px] h-[135px] rounded-xl overflow-hidden border border-[rgba(221,234,229,0.22)] bg-[#141A14] shadow-2xl shadow-black/50 z-50">
        {/* Guard the local PiP container independently */}
        <WebRTCSafetyBoundary>
          <video
            // key={localStream ? `${localStream.id}-${localStream.getVideoTracks()[0]?.id}` : 'empty'}
            ref={localVideoRef}
            id="localVideo"
            autoPlay
            playsInline
            muted
            // 🚀 Force Chrome to keep a live hardware layer composited on Attempt 0
            style={{ display: 'block', visibility: localStream ? 'visible' : 'hidden' }}
            className="w-full h-full object-cover scale-x-[-1]"
          />
        </WebRTCSafetyBoundary>
      </div>

      {/* Controls */}
      {/* <div className="h-[60px] flex-shrink-0 flex items-center justify-center gap-4 border-t border-[rgba(0,255,140,0.12)]"> */}
      <div className="h-[64px] flex-shrink-0 flex items-center justify-center gap-4 border-t border-[rgba(0,255,140,0.12)]">
        <button
          onClick={() => {
            const track = localStream?.getAudioTracks()[0];
            if (track) track.enabled = !track.enabled;
          }}
          className="px-4 h-[32px] border border-[rgba(0,255,140,0.22)] text-[10px] tracking-widest uppercase text-[#7A9A7A] hover:border-[#00FF8C] hover:text-[#00FF8C] transition-all"
        >
          mute
        </button>
        <button
          onClick={() => {
            const track = localStream?.getVideoTracks()[0];
            if (track) track.enabled = !track.enabled;
          }}
          className="px-4 h-[32px] border border-[rgba(0,255,140,0.22)] text-[10px] tracking-widest uppercase text-[#7A9A7A] hover:border-[#00FF8C] hover:text-[#00FF8C] transition-all"
        >
          cam
        </button>
       <button
          onClick={async (e) => {
            // 1. Capture the reference synchronously BEFORE the await
            const btn = e.currentTarget; 
            
            try {
              // 2. Run your toggle operation
              await handleBlurToggle();
              
              // 3. Now the reference is safely preserved in this closure
              btn.innerText = isBlurActiveRef.current ? 'Blur Off' : 'Blur On';
            } catch (err) {
              console.error('[BlurToggle] Click handler execution failed:', err);
            }
          }}
          disabled={!isInsertableStreamsSupported}
          className="px-6 h-[32px] border border-[#CC2200] text-[10px] tracking-widest uppercase text-[#CC2200] transition-all"
        >
          Blur On
        </button>
        <button
          onClick={() => {
            try {
              // 1. Trigger the bulletproof SDK teardown we built
              endSession();
            
              // 3. Force the Gate State away from 'media_connected'
              setStep('onboarding'); // Or 'expired' if you want a hard block on re-entry
            } catch (err) {
              console.error('Error cleanly dropping session layout:', err);
            }
          }}
          className="px-6 h-[32px] border border-[#CC2200] text-[10px] tracking-widest uppercase text-[#CC2200] hover:bg-[#CC2200] hover:text-[#F5F0E8] transition-all"
        >
          ✕ end
        </button>
      </div>
    </div>
  );
}