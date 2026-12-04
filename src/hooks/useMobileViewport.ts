import { useEffect, useState } from 'react';

interface MobileViewportState {
  viewportHeight: number;
  viewportOffsetTop: number;
  isKeyboardOpen: boolean;
}

export function useMobileViewport(): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>(() => ({
    viewportHeight:
      typeof window !== 'undefined'
        ? (window.visualViewport?.height ?? window.innerHeight)
        : 800,
    viewportOffsetTop:
      typeof window !== 'undefined' ? (window.visualViewport?.offsetTop ?? 0) : 0,
    isKeyboardOpen: false,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    function update() {
      const vv = window.visualViewport;
      const height = vv ? vv.height : window.innerHeight;
      const offsetTop = vv ? vv.offsetTop : 0;
      const isNarrow = window.innerWidth < 768;
      const keyboardLikelyOpen =
        isNarrow && window.innerHeight - height > 140;

      setState((prev) => {
        if (
          Math.abs(prev.viewportHeight - height) < 1 &&
          Math.abs(prev.viewportOffsetTop - offsetTop) < 1 &&
          prev.isKeyboardOpen === keyboardLikelyOpen
        ) {
          return prev;
        }
        return {
          viewportHeight: height,
          viewportOffsetTop: offsetTop,
          isKeyboardOpen: keyboardLikelyOpen,
        };
      });
    }

    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);

    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return state;
}
