import { motion, useReducedMotion } from "framer-motion";
import { ReactNode, useEffect } from "react";
import { useLocation } from "react-router-dom";

interface PageTransitionProps {
  children: ReactNode;
}

// Define route order from left to right (based on bottom nav)
const routeOrder = ["/", "/discover", "/notifications", "/profile", "/messages", "/saved", "/settings"];

let previousRouteIndex = 0;

const getRouteIndex = (pathname: string): number => {
  if (pathname.startsWith("/u/")) return 4;
  if (pathname.startsWith("/post/")) return 4;
  if (pathname.startsWith("/conversation/")) return 5;

  const index = routeOrder.indexOf(pathname);
  return index >= 0 ? index : routeOrder.length;
};

export const PageTransition = ({ children }: PageTransitionProps) => {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const currentIndex = getRouteIndex(location.pathname);
  const direction = currentIndex >= previousRouteIndex ? 1 : -1;

  useEffect(() => {
    previousRouteIndex = currentIndex;
  }, [currentIndex]);

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 1 } : { opacity: 0, x: direction * 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={reduceMotion
        ? { duration: 0 }
        : { type: "tween", ease: [0.2, 0, 0, 1], duration: 0.18 }}
      className="w-full h-full"
    >
      {children}
    </motion.div>
  );
};
