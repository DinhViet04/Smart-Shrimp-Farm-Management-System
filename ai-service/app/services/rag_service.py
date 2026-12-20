import time
import re
from typing import List, Dict, Any, Optional
from openai import OpenAI
from app.core.config import settings
from app.core.logging import logger
from app.schemas.chat_schema import (
    AskChatRequest, 
    AskChatResponse, 
    CitationSource, 
    PondRealtimeContext
)
from app.services.vector_store import vector_store

class RAGService:
    def __init__(self):
        self._openai_client: Optional[OpenAI] = None
        self._init_client()

    def _init_client(self):
        api_key = settings.OPENAI_API_KEY or ""
        if api_key and not api_key.startswith("your_openai"):
            try:
                self._openai_client = OpenAI(api_key=api_key)
                logger.info("OpenAI Client initialized for RAG text generation (model: %s).", settings.OPENAI_CHAT_MODEL)
            except Exception as e:
                logger.warning(f"Could not initialize OpenAI client for chat: {e}")
                self._openai_client = None
        else:
            self._openai_client = None

    def refresh_client(self):
        self._init_client()

    def _is_weather_inquiry(self, text: str) -> bool:
        if not text:
            return False
        q = text.lower().strip()

        # 1. Các câu hỏi kỹ thuật nuôi tôm (dù có từ bão, mưa cũng không phải hỏi thời tiết thực tế)
        technical_keywords = [
            "phải như thế nào", "như thế nào", "the nao", "làm sao", "lam sao", "làm gì", "lam gi",
            "xử lý", "xu ly", "phòng ngừa", "phong ngua", "phác đồ", "phac do",
            "cho ăn", "cho an", "giảm ăn", "giam an", "cắt cữ", "cat cu",
            "bị sốc", "bi soc", "đục cơ", "duc co", "tôm", "ao", "nếu trời", "khi trời", "chuẩn bị gì"
        ]
        is_technical = any(kw in q for kw in technical_keywords)

        # 2. Câu hỏi trực tiếp hỏi về thời tiết thực tế / dự báo thời tiết
        explicit_weather = [
            "thời tiết hôm nay", "thoi tiet hom nay",
            "thời tiết hiện tại", "thoi tiet hien tai",
            "thời tiết ngày mai", "thoi tiet ngay mai",
            "dự báo thời tiết", "du bao thoi tiet",
            "dự báo", "du bao",
            "thời tiết thế nào", "thoi tiet the nao",
            "thời tiết ra sao", "thoi tiet ra sao",
            "thời tiết sao", "thoi tiet sao",
            "thời tiết ở", "thoi tiet o",
            "thời tiết tại", "thoi tiet tai",
            "thời tiết khu vực", "thoi tiet khu vuc",
            "hôm nay trời có mưa không", "hom nay troi co mua khong",
            "hôm nay có mưa không", "hom nay co mua khong",
            "trời hôm nay thế nào", "troi hom nay the nao",
            "nhiệt độ hôm nay", "nhiet do hom nay",
            "nhiệt độ hiện tại", "nhiet do hien tai",
            "nhiệt độ ngoài trời", "nhiet do ngoai troi",
            "độ ẩm không khí", "do am khong khi",
            "có bão không", "co bao khong",
            "sắp có bão không", "sap co bao khong",
            "weather", "forecast"
        ]

        if any(kw in q for kw in explicit_weather):
            return True

        if is_technical:
            return False

        secondary_weather = [
            "thời tiết", "thoi tiet", "có mưa không", "co mua khong",
            "mưa không", "mua khong", "sắp mưa", "sap mua", "hôm nay trời", "hom nay troi"
        ]
        if any(kw in q for kw in secondary_weather):
            return True

        if "nhiệt độ" in q or "nhiet do" in q:
            if not any(w in q for w in ["nước", "nuoc", "ao", "thích hợp", "thich hop"]):
                return True

        return False

    def _is_casual_greeting(self, text: str) -> bool:
        if not text:
            return False
        import re
        q = text.lower().strip()
        patterns = [
            r"^(chào|xin chào|hello|hi|helo|alo|hey|ê|hế lô)(\s+.*)?$",
            r"^(tao|tôi|mình|anh|chị|em)\s+tên\s+(là\s+)?([a-zA-ZÀ-ỹ\s]+)$",
            r"^(bạn|mày|em)\s+là\s+ai",
            r"^(giới thiệu|gioi thieu)(\s+về\s+bạn)?",
            r"^(cảm ơn|cam on|thanks|thank you|ok|oke|được rồi|tạm biệt|bye)$",
            r"^test$",
        ]
        return any(re.match(p, q, re.IGNORECASE) for p in patterns)

    def ask(self, request: AskChatRequest) -> AskChatResponse:
        """Thực thi pipeline RAG: Retrieval -> Context Augmentation -> Generation."""
        start_time = time.time()
        question = request.question.strip()
        
        if not question:
            return AskChatResponse(
                answer="Vui lòng nhập câu hỏi của bạn.",
                executionTimeSeconds=0.0
            )

        is_greeting = self._is_casual_greeting(question)
        is_weather_query = self._is_weather_inquiry(question)

        # 1. RETRIEVAL: Tìm kiếm Top-3 chunks tương quan nhất
        # Nếu là câu chào hỏi, không tìm kiếm chunk cẩm nang để tránh đưa tài liệu không liên quan
        matched_chunks = []
        if not is_greeting:
            raw_chunks = vector_store.similarity_search(query=question, top_k=3, min_score=0.40)
            # Chỉ giữ các chunk có độ khớp thực sự (>= 0.40)
            matched_chunks = [c for c in raw_chunks if c.get("score", 0) >= 0.40]

        has_high_relevance_local = any(chunk.get("score", 0) >= 0.55 for chunk in matched_chunks)
        
        sources: List[CitationSource] = []
        context_docs_text = []
        source_type = None

        if has_high_relevance_local:
            source_type = "LOCAL_DOCUMENT"
            for idx, chunk in enumerate(matched_chunks):
                sources.append(CitationSource(
                    documentTitle=chunk["documentTitle"],
                    category=chunk.get("category"),
                    chunkIndex=chunk["chunkIndex"],
                    snippet=chunk["content"][:160] + "...",
                    relevanceScore=chunk["score"]
                ))
                context_docs_text.append(f"[TÀI LIỆU CẨM NANG {idx + 1} - \"{chunk['documentTitle']}\" (Độ khớp {int(chunk['score']*100)}%)]:\n{chunk['content']}")
        elif matched_chunks:
            source_type = "HYBRID"
            for idx, chunk in enumerate(matched_chunks):
                sources.append(CitationSource(
                    documentTitle=chunk["documentTitle"],
                    category=chunk.get("category"),
                    chunkIndex=chunk["chunkIndex"],
                    snippet=chunk["content"][:160] + "...",
                    relevanceScore=chunk["score"]
                ))
                context_docs_text.append(f"[TÀI LIỆU THAM KHẢO {idx + 1} - \"{chunk['documentTitle']}\"]:\n{chunk['content']}")

        knowledge_context = "\n\n".join(context_docs_text) if context_docs_text else "Không có tài liệu cẩm nang nội bộ nào liên quan trực tiếp đến câu hỏi này."

        # 2. DYNAMIC POND CONTEXT INJECTION: Dữ liệu thực tế ao nuôi
        pond_ctx_text = ""
        target_pond_name = None
        recommendations: List[str] = []

        if request.pondContext:
            p = request.pondContext
            target_pond_name = p.pondName

            # Tính waterVolume nếu chưa có (backend mới sẽ gửi sẵn, fallback tính lại)
            area = p.areaSize or 0
            dep = p.depth or 1.2
            water_vol = round(p.waterVolume, 2) if p.waterVolume else round(area * dep, 2)

            if p.pondName or area or p.doc is not None or p.latestWaterQuality:
                pond_ctx_text = f"\n[DỮ LIỆU THỰC TẾ AO NUÔI: {p.pondName or 'AO ĐƯỢC CHỌN'} - DÙNG ĐỂ TÍNH LIỀU LƯỢNG THUỐC CHÍNH XÁC]:\n"
                if p.farmName:
                    pond_ctx_text += f"- Trang trại: {p.farmName}\n"
                if area:
                    pond_ctx_text += f"- Diện tích ao: {area} m²\n"
                    pond_ctx_text += f"- Độ sâu trung bình: {dep} m\n"
                    pond_ctx_text += f"- ⚠️ THỂ TÍCH NƯỚC AO (ĐÃ TÍNH): {water_vol} m³ (= {area} m² × {dep} m) — AI BẮT BUỘC dùng số này để tính tổng lượng thuốc/hóa chất cần dùng cho ao\n"
                if p.doc is not None:
                    pond_ctx_text += f"- Ngày nuôi (DOC): {p.doc} ngày\n"
                if p.initialShrimpCount:
                    pond_ctx_text += f"- Số lượng giống thả: {p.initialShrimpCount:,} con\n"
                if p.shrimpDensity:
                    pond_ctx_text += f"- Mật độ nuôi: {p.shrimpDensity} con/m²\n"
                if p.stage:
                    pond_ctx_text += f"- Giai đoạn phát triển: {p.stage}\n"

                if p.latestWaterQuality and not is_greeting:
                    w = p.latestWaterQuality
                    pond_ctx_text += f"- Chỉ số đo nước gần nhất: pH: {w.ph or 'Chưa đo'}, DO (Oxy): {w.dissolvedOxygen or 'Chưa đo'} mg/L, Độ mặn: {w.salinity or 'Chưa đo'}‰, Nhiệt độ: {w.temperature or 'Chưa đo'}°C, NH3: {w.nh3 or 'Chưa đo'} mg/L, NO2: {w.no2 or 'Chưa đo'} mg/L{f', Kiềm: {w.alkalinity} mg/L' if w.alkalinity else ''}\n"
                    
                    # Rule-based auto recommendations
                    if w.ph and (w.ph < 7.5 or w.ph > 8.3):
                        recommendations.append(f"Hiệu chỉnh độ pH ({w.ph}) về khoảng an toàn 7.5 - 8.3")
                    if w.dissolvedOxygen and w.dissolvedOxygen < 4.5:
                        recommendations.append(f"Tăng cường sục khí & quạt nước ngay (DO hiện tại {w.dissolvedOxygen} mg/L)")
                    if w.nh3 and w.nh3 > 0.1:
                        recommendations.append(f"Khí độc NH3 cao ({w.nh3} mg/L) - Cần giảm thức ăn và tạt vi sinh Yucca")

            if p.inventory:
                pond_ctx_text += f"\n[DANH MỤC THUỐC & HÓA CHẤT HIỆN CÓ TRONG KHO VẬT TƯ CỦA TRANG TRẠI (TỔNG CỘNG: {len(p.inventory)} MẶT HÀNG)]:\n"
                for idx, item in enumerate(p.inventory):
                    cat_name = "Thuốc / Men vi sinh" if item.get("category") == "MEDICINE" else "Hóa chất / Khoáng" if item.get("category") == "CHEMICAL" else item.get("category", "")
                    farm_tag = f" | Trang trại: {item.get('farmName')}" if item.get("farmName") else ""
                    pond_ctx_text += f"- [{idx + 1}] Tên: \"{item.get('itemName') or item.get('name')}\" | Loại: {cat_name}{farm_tag} | Tồn kho thực tế: {item.get('quantity')} {item.get('unit')}"
                    if item.get("description"):
                        pond_ctx_text += f" | Công dụng: {item.get('description')}"
                    pond_ctx_text += "\n"

            # CHỈ ĐƯA THỜI TIẾT VÀO CONTEXT KHI NGƯỜI DÙNG THỰC SỰ HỎI VỀ THỜI TIẾT
            if p.weather and is_weather_query:
                wt = p.weather
                pond_ctx_text += f"\n[DỮ LIỆU THỜI TIẾT THỰC TẾ HÔM NAY - KHU VỰC {(wt.cityName or 'TRANG TRẠI').upper()}]:\n"
                if wt.temperature is not None:
                    pond_ctx_text += f"- Nhiệt độ không khí: {wt.temperature}°C (Cảm giác: {wt.feelsLike or wt.temperature}°C)\n"
                if wt.description:
                    pond_ctx_text += f"- Hiện trạng thời tiết: {wt.description}\n"
                if wt.humidity is not None:
                    pond_ctx_text += f"- Độ ẩm: {wt.humidity}% | Áp suất: {wt.pressure or 1010} hPa\n"
                if wt.windSpeed is not None:
                    pond_ctx_text += f"- Tốc độ gió: {wt.windSpeed} m/s\n"
                if wt.rain1h is not None and wt.rain1h > 0:
                    pond_ctx_text += f"- Lượng mưa: {wt.rain1h} mm (Đang có mưa)\n"
                elif wt.isRaining:
                    pond_ctx_text += f"- Trạng thái: Đang có mưa\n"
                if wt.recordedAt:
                    pond_ctx_text += f"- Thời điểm ghi nhận: {wt.recordedAt} ({wt.provider or 'Dữ liệu thời gian thực'})\n"

                # Rule-based auto weather recommendations
                if wt.isRaining:
                    recommendations.append(f"Thời tiết đang mưa ({wt.description}) - Bật quạt sục khí liên tục, tạt vôi đệm pH và kiểm tra DO đáy ao")
                elif wt.isHot:
                    recommendations.append(f"Thời tiết nắng nóng gay gắt ({wt.temperature}°C) - Tránh kéo nhá lúc trưa, che lưới lan giảm sốc nhiệt")
                elif wt.isCold:
                    recommendations.append(f"Thời tiết lạnh ({wt.temperature}°C) - Cắt giảm 50% thức ăn, tránh xáo động đáy ao")
                elif wt.isWindy:
                    recommendations.append(f"Gió mạnh ({wt.windSpeed} m/s) - Kiểm tra bờ ao và hệ thống lưới chắn gió")

        # Nếu KHÔNG phải chào hỏi, KHÔNG phải hỏi thời tiết, và RAG nội bộ KHÔNG có chunk đạt ngưỡng (>= 0.55):
        # Dừng ngay và trả hasLocalKnowledge=False để Backend chuyển sang Tầng 3 (tìm & trích xuất từ nguồn tin cậy).
        if not is_greeting and not is_weather_query and not has_high_relevance_local:
            exec_time = round(time.time() - start_time, 3)
            return AskChatResponse(
                answer="",
                sources=[],
                pondName=target_pond_name,
                recommendations=recommendations,
                sourceType="NONE",
                hasLocalKnowledge=False,
                weather=None,
                executionTimeSeconds=exec_time
            )

        # 3. LLM INFERENCE (OpenAI GPT-4o-mini) - CHỈ bám sát RAG nội bộ / dữ liệu ao / thời tiết
        if self._openai_client and settings.OPENAI_API_KEY:
            try:
                system_prompt = f"""Bạn là Trợ Lý Kỹ Thuật Nuôi Tôm Thông Minh AI của hệ thống Smart Shrimp Farm Management (SSFM).
Nhiệm vụ của bạn là trả lời ĐÚNG TRỌNG TÂM câu hỏi kỹ thuật CHỈ dựa trên KHO TÀI LIỆU CẨM NANG NỘI BỘ và DỮ LIỆU AO / THỜI TIẾT THỰC TẾ được cung cấp dưới đây.

{pond_ctx_text}

KHO TÀI LIỆU CẨM NANG NỘI BỘ TRANG TRẠI (RAG CONTEXT):
{knowledge_context}

NGUYÊN TẮC BẮT BUỘC TUÂN THỦ:
1. [CHỈ DÙNG CẨM NANG NỘI BỘ & ĐÚNG TRỌNG TÂM]:
   - Với câu hỏi kỹ thuật: CHỈ sử dụng thông tin có trong KHO TÀI LIỆU CẨM NANG NỘI BỘ ở trên. TUYỆT ĐỐI KHÔNG tự thêm kiến thức bên ngoài cẩm nang.
   - Nếu các đoạn cẩm nang trên KHÔNG có đủ thông tin hoặc KHÔNG trả lời trực tiếp được câu hỏi kỹ thuật của người dùng (và câu hỏi không phải chào hỏi hay hỏi thời tiết), chỉ trả lời đúng một từ: NOT_IN_DOCUMENT (để hệ thống tự động tìm từ nguồn tin cậy đã cấu hình).
   - Trả lời thẳng vào trọng tâm câu hỏi, không lan man sang các ao nuôi nếu người dùng không hỏi về ao của họ.

2. [XỬ LÝ DỮ LIỆU THỜI TIẾT]:
   - CHỈ ĐỀ CẬP ĐẾN THỜI TIẾT KHI NGƯỜI DÙNG CÓ HỎI VỀ THỜI TIẾT.
   - Nếu câu hỏi KHÔNG hỏi về thời tiết, TUYỆT ĐỐI KHÔNG tự ý chèn thông tin thời tiết vào câu trả lời.

3. [QUY TẮC TRÌNH BÀY & NGUỒN THAM KHẢO]:
   - TUYỆT ĐỐI KHÔNG thêm dòng ghi chú "Nguồn tham khảo", "Cẩm nang", "Tài liệu" ở cuối câu trả lời (hệ thống tự gắn nguồn riêng).
   - Trả lời trực tiếp bằng tiếng Việt tự nhiên, sạch đẹp: chỉ dùng tiêu đề in đậm (**...**) và gạch đầu dòng (- ), in đậm các từ khóa, liều lượng, số liệu quan trọng. Không dùng ký hiệu #, ##, ###, ---, ngoặc vuông kỹ thuật ([...]), backtick (`) hay mũi tên ->.

4. [TÍNH LIỀU LƯỢNG THUỐC/HÓA CHẤT & ĐỐI CHIẾU KHO]:
   - Khi cẩm nang có đề cập thuốc/hóa chất và có dữ liệu ao (THỂ TÍCH NƯỚC AO m³), hãy tính tổng lượng dùng theo thể tích ao (hiển thị rõ công thức).
   - Nếu có [DANH MỤC THUỐC & HÓA CHẤT HIỆN CÓ TRONG KHO], chỉ đối chiếu gọn các mặt hàng liên quan trực tiếp đến biện pháp xử lý: ghi rõ **Có sẵn trong kho** (kèm số lượng tồn và tên trang trại nếu có) hoặc **Kho hiện chưa có** (cần mua bổ sung)."""

                messages = [{"role": "system", "content": system_prompt}]
                
                # History (nếu có)
                if request.conversationHistory:
                    for hist in request.conversationHistory[-4:]:
                        messages.append({"role": hist.role, "content": hist.content})

                messages.append({"role": "user", "content": question})

                completion = self._openai_client.chat.completions.create(
                    model=settings.OPENAI_CHAT_MODEL,
                    messages=messages,
                    temperature=0.2
                )
                answer_text = (completion.choices[0].message.content or "").strip()
                if not is_greeting and not is_weather_query and re.match(r"^NOT_IN_DOCUMENT\b", answer_text, re.IGNORECASE):
                    exec_time = round(time.time() - start_time, 3)
                    return AskChatResponse(
                        answer="",
                        sources=[],
                        pondName=target_pond_name,
                        recommendations=recommendations,
                        sourceType="NONE",
                        hasLocalKnowledge=False,
                        weather=None,
                        executionTimeSeconds=exec_time
                    )
            except Exception as err:
                logger.error(f"OpenAI completion error: {err}")
                answer_text = self._build_fallback_answer(question, matched_chunks, pond_ctx_text)
        else:
            answer_text = self._build_fallback_answer(question, matched_chunks, pond_ctx_text)

        answer_text = self._strip_reference_sources(answer_text)
        exec_time = round(time.time() - start_time, 3)
        return AskChatResponse(
            answer=answer_text,
            sources=sources if has_high_relevance_local else [],
            pondName=target_pond_name,
            recommendations=recommendations,
            sourceType="LOCAL_DOCUMENT" if has_high_relevance_local else None,
            hasLocalKnowledge=bool(has_high_relevance_local),
            weather=None,
            executionTimeSeconds=exec_time
        )

    def _strip_reference_sources(self, text: str) -> str:
        if not text:
            return ""
        cleaned = re.sub(
            r'(?:\r?\n)+\s*(?:📖\s*|📚\s*|🔗\s*)?(?:Nguồn\s*(?:tham\s*khảo|trích\s*dẫn|bài\s*viết)?|Tài\s*liệu\s*tham\s*khảo|Cẩm\s*nang\s*tham\s*khảo)[\s\S]*$',
            '',
            text,
            flags=re.IGNORECASE
        )
        cleaned = re.sub(r'\s*\(\s*\[[^\]]+\]\(https?://[^)]+\)\s*\)', '', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'\[([^\]]+)\]\(https?://[^)]+\)', r'\1', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'(?:✅\s*)?\[CÓ SẴN TRONG KHO([^\]]*)\]', r'**Có sẵn trong kho\1**', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'(?:⚠️\s*)?\[KHO HIỆN CHƯA CÓ([^\]]*)\]', r'**Kho hiện chưa có\1**', cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'^\s*#{1,6}\s+(.+)$', lambda m: f"**{m.group(1).replace('**', '').strip()}**", cleaned, flags=re.MULTILINE)
        cleaned = re.sub(r'^\s*[-*_]{3,}\s*$', '', cleaned, flags=re.MULTILINE)
        cleaned = re.sub(r'^\s*>\s?', '', cleaned, flags=re.MULTILINE)
        cleaned = re.sub(r'\s+(?:->|=>)\s+', ' → ', cleaned)
        cleaned = re.sub(r'\n{3,}', '\n\n', cleaned)
        return cleaned.strip()

    def _build_fallback_answer(self, question: str, matches: List[Dict[str, Any]], pond_ctx: str) -> str:
        res = ""
        if pond_ctx:
            res += f"{pond_ctx}\n"

        if matches:
            for m in matches:
                res += f"{m['content']}\n\n"
            res += "💡 *Khuyến nghị:* Hãy kiểm tra kỹ các thông số ao thực tế vào mỗi buổi sáng và chiều để điều chỉnh môi trường kịp thời."
        else:
            res += f"🤖 Cảm ơn bạn đã đặt câu hỏi về: **\"{question}\"**.\n\n" \
                   f"Hiện tại trong kho tri thức nội bộ chưa có đoạn trích nào khớp chính xác với câu hỏi này (Hệ thống đang chạy ngoại tuyến không kết nối OpenAI).\n\n" \
                   f"Bạn có thể hỏi về các chủ đề: **Độ pH, Oxy hòa tan DO, FCR, Khí độc NH3/NO2, và Bệnh phân trắng**."
        return res

rag_service = RAGService()
