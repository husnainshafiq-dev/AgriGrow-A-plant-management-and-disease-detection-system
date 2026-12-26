import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from '../Home';

const detector = vi.hoisted(() => ({
    marked: false,
    load: vi.fn(),
    loaded: vi.fn(),
}));

vi.mock('../../offlineModelMeta', () => ({
    isOfflineModelMarkedInstalled: () => detector.marked,
}));
vi.mock('../../offlineModel', () => ({
    loadOfflineModel: detector.load,
    isModelLoaded: detector.loaded,
}));
vi.mock('../../context/LanguageContext', () => ({
    useLanguage: () => ({ t: (key) => key }),
}));
vi.mock('../../offlineStorage', () => ({
    saveOfflineScan: vi.fn(),
    syncToServer: vi.fn(),
}));
vi.mock('../../components/BookmarkButton', () => ({ default: () => null }));

const page = (isOnline) => (
    <MemoryRouter>
        <Home isOnline={isOnline} modelReady={false} loadingStatus="" />
    </MemoryRouter>
);

describe('offline detector availability', () => {
    beforeEach(() => {
        detector.marked = false;
        detector.load.mockReset();
        detector.loaded.mockReset();
        localStorage.clear();
    });

    it('removes upload and analyse controls when the app goes offline without a saved detector', async () => {
        const view = render(page(true));
        expect(screen.getByRole('button', { name: 'Save for offline' })).toBeInTheDocument();
        expect(screen.getByText(/Online detector/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toBeInTheDocument();

        view.rerender(page(false));
        expect(await screen.findByText('Offline detector unavailable')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Locked plant disease detector' })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByText(/Turn on mobile data or Wi-Fi to use the online detector/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save for offline' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Upload a leaf image' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Select Image to Analyse/i })).not.toBeInTheDocument();
        expect(document.querySelector('input[type="file"]')).toBeNull();
    });

    it('does not trust an installed marker when the saved model cannot load', async () => {
        detector.marked = true;
        detector.load.mockResolvedValue(null);
        detector.loaded.mockReturnValue(false);
        localStorage.setItem('agrigrow_model_version', '4.0.0');

        render(page(false));
        await waitFor(() => expect(screen.getByText('Offline detector unavailable')).toBeInTheDocument());
        expect(screen.queryByRole('button', { name: 'Upload a leaf image' })).not.toBeInTheDocument();
        expect(localStorage.getItem('agrigrow_model_version')).toBeNull();
        expect(detector.load).toHaveBeenCalledWith(undefined, { offlineOnly: true });
    });

    it('enables upload only after the saved model loads offline', async () => {
        detector.marked = true;
        detector.load.mockResolvedValue({});
        detector.loaded.mockReturnValue(true);

        render(page(false));
        expect(screen.queryByRole('button', { name: 'Upload a leaf image' })).not.toBeInTheDocument();
        expect(await screen.findByText('Offline detector ready')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toBeInTheDocument();
    });
});
