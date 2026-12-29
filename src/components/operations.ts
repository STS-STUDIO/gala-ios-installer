// Modified by STS Studio - 2026
import { AppError } from "../errors";

export type Operation = {
  id: string;
  titleKey: string;
  successMessageKey?: string;
  successTitleKey?: string;
  steps: OperationStep[];
};

export type OperationStep = {
  id: string;
  titleKey: string;
};

export type OperationState = {
  current: Operation;
  completed: string[];
  started: string[];
  failed: {
    stepId: string;
    extraDetails: AppError;
  }[];
};

type OperationInfoUpdate = {
  updateType: "started" | "finished";
  stepId: string;
};

type OperationFailedUpdate = {
  updateType: "failed";
  stepId: string;
  extraDetails: AppError;
};

export type OperationUpdate = OperationInfoUpdate | OperationFailedUpdate;

export const installGalaHelperBundleOperation: Operation = {
  id: "install_gala_helper_bundle",
  titleKey: "operations.install_gala_helper_bundle_title",
  successTitleKey: "operations.install_gala_helper_bundle_success_title",
  successMessageKey: "operations.install_gala_helper_bundle_success_message",
  steps: [
    {
      id: "download_bundle",
      titleKey: "operations.step_download_helper_bundle",
    },
    {
      id: "install_gala_helper",
      titleKey: "operations.step_install_gala_helper",
    },
    {
      id: "pair_gala_helper",
      titleKey: "operations.step_pair_gala_helper",
    },
    {
      id: "install_gala",
      titleKey: "operations.step_install_gala",
    },
  ],
};

export const installGalaHelperOnlyOperation: Operation = {
  id: "install_gala_helper_only",
  titleKey: "operations.install_gala_helper_only_title",
  successTitleKey: "operations.install_gala_helper_only_success_title",
  successMessageKey: "operations.install_gala_helper_only_success_message",
  steps: [
    {
      id: "download_gala_helper",
      titleKey: "operations.step_download_gala_helper",
    },
    {
      id: "install_gala_helper",
      titleKey: "operations.step_install_gala_helper",
    },
    {
      id: "pair_gala_helper",
      titleKey: "operations.step_pair_gala_helper",
    },
  ],
};

export const installGalaFullOperation: Operation = {
  id: "install_gala_full",
  titleKey: "operations.install_gala_full_title",
  successTitleKey: "operations.install_gala_full_success_title",
  successMessageKey: "operations.install_gala_full_success_message",
  steps: [
    {
      id: "download_bundle",
      titleKey: "operations.step_download_full_bundle",
    },
    {
      id: "install_sidestore",
      titleKey: "operations.step_install_sidestore",
    },
    {
      id: "pair_sidestore",
      titleKey: "operations.step_pair_sidestore",
    },
    {
      id: "install_stikdebug",
      titleKey: "operations.step_install_stikdebug",
    },
    {
      id: "pair_stikdebug",
      titleKey: "operations.step_pair_stikdebug",
    },
    {
      id: "install_gala",
      titleKey: "operations.step_install_gala",
    },
  ],
};

export const installGalaQuickOperation: Operation = {
  id: "install_gala_quick",
  titleKey: "operations.install_gala_quick_title",
  successTitleKey: "operations.install_gala_quick_success_title",
  successMessageKey: "operations.install_gala_quick_success_message",
  steps: [
    {
      id: "download_bundle",
      titleKey: "operations.step_download_quick_bundle",
    },
    {
      id: "install_stikdebug",
      titleKey: "operations.step_install_stikdebug",
    },
    {
      id: "pair_stikdebug",
      titleKey: "operations.step_pair_stikdebug",
    },
    {
      id: "install_gala",
      titleKey: "operations.step_install_gala",
    },
  ],
};

export const installGalaOnlyOperation: Operation = {
  id: "install_gala_only",
  titleKey: "operations.install_gala_only_title",
  successTitleKey: "operations.install_gala_only_success_title",
  successMessageKey: "operations.install_gala_only_success_message",
  steps: [
    {
      id: "download_gala",
      titleKey: "operations.step_download_gala",
    },
    {
      id: "install_gala",
      titleKey: "operations.step_install_gala",
    },
  ],
};

export const installStikDebugOperation: Operation = {
  id: "install_stikdebug",
  titleKey: "operations.install_stikdebug_title",
  successTitleKey: "operations.install_stikdebug_success_title",
  successMessageKey: "operations.install_stikdebug_success_message",
  steps: [
    {
      id: "download_stikdebug",
      titleKey: "operations.step_download_stikdebug",
    },
    {
      id: "install_stikdebug",
      titleKey: "operations.step_install_stikdebug",
    },
    {
      id: "pair_stikdebug",
      titleKey: "operations.step_pair_stikdebug",
    },
  ],
};

export const installSideStoreOperation: Operation = {
  id: "install_sidestore",
  titleKey: "operations.install_sidestore_title",
  successTitleKey: "operations.install_sidestore_success_title",
  successMessageKey: "operations.install_sidestore_success_message",
  steps: [
    {
      id: "download",
      titleKey: "operations.install_sidestore_step_download",
    },
    {
      id: "install",
      titleKey: "operations.install_sidestore_step_install",
    },
    {
      id: "pairing",
      titleKey: "operations.install_sidestore_step_pairing",
    },
  ],
};

export const installLiveContainerOperation: Operation = {
  id: "install_sidestore",
  titleKey: "operations.install_livecontainer_title",
  successTitleKey: "operations.install_livecontainer_success_title",
  successMessageKey: "operations.install_livecontainer_success_message",
  steps: [
    {
      id: "download",
      titleKey: "operations.install_livecontainer_step_download",
    },
    {
      id: "install",
      titleKey: "operations.install_livecontainer_step_install",
    },
    {
      id: "pairing",
      titleKey: "operations.install_livecontainer_step_pairing",
    },
  ],
};

export const sideloadOperation: Operation = {
  id: "sideload",
  titleKey: "operations.sideload_title",
  steps: [
    {
      id: "install",
      titleKey: "operations.sideload_step_install",
    },
  ],
};
