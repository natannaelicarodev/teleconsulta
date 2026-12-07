import { render, screen } from '@testing-library/react';
import { FakeTrack, fakeStream } from '@teleconsulta/media/testing';
import { CameraPreview } from './CameraPreview';

describe('CameraPreview', () => {
  it('shows the stream in a muted, mirrored video', () => {
    const stream = fakeStream(new FakeTrack('video'));
    render(<CameraPreview stream={stream} cameraOn />);

    const video = screen.getByLabelText(
      'Prévia da sua câmera',
    ) as HTMLVideoElement;
    expect(video.srcObject).toBe(stream);
    expect(video.muted).toBe(true);
    expect(video.className).toContain('-scale-x-100');
  });

  it('says the camera is off', () => {
    render(
      <CameraPreview
        stream={fakeStream(new FakeTrack('audio'))}
        cameraOn={false}
      />,
    );

    expect(screen.getByText('Câmera desligada')).toBeTruthy();
    expect(screen.queryByLabelText('Prévia da sua câmera')).toBeNull();
  });

  it('shows nothing while the camera is starting', () => {
    render(<CameraPreview stream={null} cameraOn />);

    expect(screen.queryByText('Câmera desligada')).toBeNull();
  });
});
