# Import the app before any test imports cv2, so the decoder pixel cap set in
# app.vision.scan is active exactly as in production.
import app.main  # noqa: F401
