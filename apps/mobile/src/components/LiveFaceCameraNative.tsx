import { NativeSyntheticEvent, Platform, requireNativeComponent, ViewProps } from 'react-native';

export interface LiveCameraMetricsEvent {
  fps: number;
  faceDetected: boolean;
  roll: number;
  yaw?: number;
}

export interface LiveCameraPhotoEvent {
  uri: string;
}

export interface LiveCameraErrorEvent {
  message: string;
}

export interface NativeLiveCameraProps extends ViewProps {
  showMesh: boolean;
  overlayStyle: string;
  onMetrics?: (e: NativeSyntheticEvent<LiveCameraMetricsEvent>) => void;
  onPhotoCaptured?: (e: NativeSyntheticEvent<LiveCameraPhotoEvent>) => void;
  onCameraError?: (e: NativeSyntheticEvent<LiveCameraErrorEvent>) => void;
}

// Register the native view ONCE across the entire JS bundle to avoid
// "Tried to register two views with the same name StyleAiLiveFaceCameraView".
export const NativeLiveFaceCameraView =
  Platform.OS === 'android'
    ? requireNativeComponent<NativeLiveCameraProps>('StyleAiLiveFaceCameraView')
    : null;
