import base64
import json
import uuid

from django.core.files.base import ContentFile
from django.http import JsonResponse
from django.shortcuts import render, redirect, get_object_or_404
from django.views.decorators.http import require_POST

from .ai_client import get_dermatologist_reply, build_user_content
from .models import Consultation, Message


def home(request):
    return render(request, "consultation/home.html")


def new_consultation(request):
    if not request.session.session_key:
        request.session.save()
    consultation = Consultation.objects.create(session_key=request.session.session_key or "")
    return redirect("consult", pk=consultation.id)


def consult(request, pk):
    consultation = get_object_or_404(Consultation, pk=pk)
    messages = consultation.messages.all()
    return render(
        request,
        "consultation/consult.html",
        {"consultation": consultation, "messages": messages},
    )


def _decode_image(image_data_url: str, prefix: str):
    header, b64data = image_data_url.split(",", 1)
    ext = "jpg"
    if "png" in header:
        ext = "png"
    elif "webp" in header:
        ext = "webp"
    binary = base64.b64decode(b64data)
    return ContentFile(binary, name=f"{prefix}-{uuid.uuid4().hex[:10]}.{ext}")


def _history_for_claude(consultation):
    """Rebuild the full Claude message list from stored turns."""
    history = []
    for msg in consultation.messages.all():
        if msg.role == Message.ROLE_USER:
            image_data_url = None
            if msg.image:
                try:
                    with msg.image.open("rb") as f:
                        raw = f.read()
                    b64 = base64.b64encode(raw).decode("ascii")
                    ext = msg.image.name.rsplit(".", 1)[-1].lower()
                    mime = "image/png" if ext == "png" else "image/webp" if ext == "webp" else "image/jpeg"
                    image_data_url = f"data:{mime};base64,{b64}"
                except FileNotFoundError:
                    image_data_url = None
            content = build_user_content(msg.content, image_data_url)
            history.append({"role": "user", "content": content})
        else:
            history.append({"role": "assistant", "content": msg.content})
    return history


@require_POST
def send_message(request, pk):
    consultation = get_object_or_404(Consultation, pk=pk)
    if consultation.status == Consultation.STATUS_COMPLETE:
        return JsonResponse({"error": "This consultation has already concluded."}, status=400)

    try:
        payload = json.loads(request.body.decode("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"error": "Malformed request."}, status=400)

    text = (payload.get("text") or "").strip()
    image_data_url = payload.get("image")

    if not text and not image_data_url:
        return JsonResponse({"error": "Please describe your symptom or capture a photo first."}, status=400)

    user_msg = Message(consultation=consultation, role=Message.ROLE_USER, content=text)
    if image_data_url:
        try:
            user_msg.image = _decode_image(image_data_url, "skin")
        except Exception:
            pass
    user_msg.save()

    history = _history_for_claude(consultation)

    try:
        reply_text = get_dermatologist_reply(history)
    except RuntimeError as exc:
        return JsonResponse({"error": str(exc)}, status=500)
    except Exception as exc:  # Gemini SDK errors, network issues, etc.
        return JsonResponse({"error": f"D-Derma couldn't reach the AI service: {exc}"}, status=502)

    is_final = reply_text.strip().startswith("FINAL_ASSESSMENT:")
    clean_reply = reply_text.replace("FINAL_ASSESSMENT:", "", 1).strip() if is_final else reply_text

    assistant_msg = Message.objects.create(
        consultation=consultation,
        role=Message.ROLE_ASSISTANT,
        content=clean_reply,
        is_final_assessment=is_final,
    )

    if is_final:
        consultation.status = Consultation.STATUS_COMPLETE
        consultation.save(update_fields=["status"])

    return JsonResponse(
        {
            "reply": clean_reply,
            "is_final": is_final,
            "message_id": assistant_msg.id,
            "user_image_url": user_msg.image.url if user_msg.image else None,
        }
    )
