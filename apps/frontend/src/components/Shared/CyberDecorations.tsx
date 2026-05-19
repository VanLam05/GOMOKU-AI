import { motion } from 'motion/react';

export const CyberDecorations = () => {
  return (
    <>
      <div className="fixed inset-0 grid-bg z-0 pointer-events-none opacity-40" />
      <div className="fixed top-0 left-0 w-full h-full bg-gradient-to-tr from-surface-dim via-transparent to-surface-container opacity-50 z-0 pointer-events-none" />
      
      {/* Corner Brackets */}
      <div className="fixed top-8 left-8 w-10 h-10 border-t-2 border-l-2 border-primary-container z-10 pointer-events-none shadow-[0_0_8px_rgba(0,242,255,0.5)]" />
      <div className="fixed bottom-8 right-8 w-10 h-10 border-b-2 border-r-2 border-secondary-container z-10 pointer-events-none shadow-[0_0_8px_rgba(255,36,228,0.5)]" />
      
      {/* Glowing Orbs */}
      <div className="fixed -top-24 -right-24 w-96 h-96 bg-primary-container/5 rounded-full blur-[100px] z-0 pointer-events-none" />
      <div className="fixed -bottom-24 -left-24 w-96 h-96 bg-secondary-container/5 rounded-full blur-[100px] z-0 pointer-events-none" />
      
      {/* Side Decorative Lines */}
      <div className="fixed left-8 bottom-8 hidden md:flex flex-col gap-1 z-10 pointer-events-none">
        <div className="w-12 h-1 bg-primary-container/30" />
        <div className="w-24 h-1 bg-primary-container/10" />
        <div className="w-8 h-1 bg-primary-container/50" />
      </div>
      
      <div className="fixed right-8 top-8 hidden md:flex flex-col items-end gap-1 z-10 pointer-events-none translate-y-12">
        <div className="font-mono text-[10px] text-on-surface-variant tracking-[0.5em] rotate-90 origin-right translate-y-32">
          SYSTEM_AUTHORIZED_ONLY
        </div>
        <div className="w-1 h-32 bg-gradient-to-b from-primary-container/50 to-transparent" />
      </div>
    </>
  );
};

export const BackgroundImage = ({ src, alt }: { src: string; alt: string }) => {
  return (
    <div className="fixed inset-0 -z-10 opacity-20 pointer-events-none">
      <img 
        src={src} 
        alt={alt} 
        className="w-full h-full object-cover mix-blend-overlay"
        referrerPolicy="no-referrer"
      />
    </div>
  );
};
