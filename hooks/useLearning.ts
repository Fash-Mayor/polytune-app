import { useContext } from "react";
import { LearningContext } from "../providers/LearningProvider";

export function useLearning() {
  const context = useContext(LearningContext);

  if (!context) {
    throw new Error("useLearning must be used within a LearningProvider");
  }

  return context;
}
