import { useTranslation } from "react-i18next";
import "./viewMode.css";
import { ConfigService } from "../../assets/lib/kookit-extra-browser.min";
import { viewMode as viewModeList } from "../../constants/viewMode";
import { useAppStore } from "../../store/useAppStore";

const ViewMode = ({ showSpines = false }: { showSpines?: boolean }) => {
  const viewMode = useAppStore((s) => s.manager.viewMode);
  const handleFetchViewMode = useAppStore((s) => s.handleFetchViewMode);
  const { t } = useTranslation();
  const isSpineView = showSpines && viewMode === "spine";
  const handleChange = (mode: string) => {
    if (mode === "spine" && viewMode !== "spine") {
      ConfigService.setReaderConfig("previousSpineView", viewMode);
    }
    ConfigService.setReaderConfig("viewMode", mode);
    handleFetchViewMode();
  };
  return (
    <div className={`book-list-view${showSpines ? " book-list-view-with-switch" : ""}`}>
      {showSpines && (
        <button
          className="view-mode-switch"
          type="button"
          role="switch"
          aria-label={t("Spines")}
          aria-checked={isSpineView}
          onClick={() => {
            if (!isSpineView) {
              handleChange("spine");
              return;
            }
            const previous = ConfigService.getReaderConfig("previousSpineView");
            handleChange(["card", "list", "cover"].includes(previous) ? previous : "card");
          }}
        />
      )}
      {!isSpineView && viewModeList.map((item) => (
        <button
          type="button"
          className="card-list-mode view-mode-button"
          aria-label={t(item.name)}
          aria-pressed={viewMode === item.mode || (!showSpines && viewMode === "spine" && item.mode === "cover")}
          onClick={() => {
            handleChange(item.mode);
          }}
          key={item.mode}
        >
          <span
            data-tooltip-id="my-tooltip"
            data-tooltip-content={t(item.name)}
          >
            <span className={`icon-${item.icon}`}></span>
          </span>
        </button>
      ))}
    </div>
  );
};

export default ViewMode;
