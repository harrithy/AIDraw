import { useState, useSyncExternalStore } from "react";
import {
  getImageHostProfiles,
  getServerImageHostProfiles,
  subscribeImageHostProfiles
} from "../lib/imageHostSettings";

export const useImageHostProfiles = () =>
  useSyncExternalStore(subscribeImageHostProfiles, getImageHostProfiles, getServerImageHostProfiles);

export const useImageHostUploadSelection = () => {
  const { profiles, activeProfileId } = useImageHostProfiles();
  const [preferredProfileId, setSelectedProfileId] = useState<string | undefined>();
  const selectedHost = profiles.find((profile) => profile.id === preferredProfileId) ??
    profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0];

  return {
    profiles,
    selectedProfileId: selectedHost.id,
    setSelectedProfileId,
    selectedHost
  };
};
