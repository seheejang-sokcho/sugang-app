"use client";

import { useState, useEffect } from "react";
import { supabase } from "../lib/supabase";
import { Send, Home, RefreshCw, User, X } from "lucide-react";

// --- 상수 및 타입 정의 ---
// 🚨 테스트하실 때는 아래 시간을 현재 시간보다 과거로 바꾸시면 버튼이 활성화됩니다!
const REGISTRATION_START_TIME = new Date("2026-06-26T13:20:00"); 

export default function App() {
  const [classes, setClasses] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  
  // 모달 상태 관리
  const [selectedClass, setSelectedClass] = useState<any | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isDMModalOpen, setIsDMModalOpen] = useState(false);

  // --- 새로 추가되는 통합 수강신청 모달 상태 ---
  const [isRegModalOpen, setIsRegModalOpen] = useState(false);
  const [regId, setRegId] = useState("");
  const [regName, setRegName] = useState("");
  const [regDay1, setRegDay1] = useState("");
  const [regDay2, setRegDay2] = useState("");
  const [openDropdown, setOpenDropdown] = useState<"day1" | "day2" | null>(null); // 👈 드롭다운 스위치 추가!
  const [isSubmitting, setIsSubmitting] = useState(false); // 👈 새로 끼워 넣을 연타 방지 스위치!
  // 📸 인스타 스토리 상태 추가
  const [isStoryOpen, setIsStoryOpen] = useState(false);
  // 내 정보 상태
  const [studentId, setStudentId] = useState("");
  const [studentName, setStudentName] = useState("");
  const [myClasses, setMyClasses] = useState<any>({ day1: null, day2: null });

  // 데이터 불러오기
  const fetchData = async () => {
    const { data, error } = await supabase.from("classes").select("*").order("id", { ascending: true });
    if (data) {
      setClasses(data);
      // 카테고리 추출 (콤마로 구분된 텍스트를 쪼개서 중복 제거)
      const allCategories = data.flatMap((c) => 
        c.categories ? c.categories.split(",").map((s: string) => s.split('(')[0].trim()) : []
      );
      setCategories(Array.from(new Set(allCategories)));
    }
  };

  useEffect(() => {
    fetchData();
    // 실시간 인원수 업데이트 구독
    const subscription = supabase
      .channel("classes_channel")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "classes" }, (payload) => {
        setClasses((prev) => prev.map((c) => (c.id === payload.new.id ? payload.new : c)));
      })
      .subscribe();

    return () => { supabase.removeChannel(subscription); };
  }, []);
// 📸 스토리 5초 자동 닫힘 타이머
useEffect(() => {
  let timer: NodeJS.Timeout;
  if (isStoryOpen) {
    // 5000밀리초(5초) 뒤에 스토리를 닫도록 설정
    timer = setTimeout(() => {
      setIsStoryOpen(false);
    }, 5000);
  }
  return () => clearTimeout(timer); // 창을 일찍 닫으면 타이머 취소
}, [isStoryOpen]);
// // 🌸 통합 수강신청 폼 제출 로직 (연타 방지 + 학번 검사 + 초과 신청 차단 완벽 결합 버전!)
  const handleCentralSubmit = async () => {
    if (isSubmitting) return; // 1. 이미 제출 중이면 아무것도 안 하고 튕겨냄 (연타 방어)
    
    // 2. 학번이 5자리 숫자인지 깐깐하게 검사 (오타 방어)
    if (!regId || regId.length !== 5 || isNaN(Number(regId))) {
      return alert("학번은 5자리 숫자로 정확히 입력해주세요! (예: 30101)"); 
    }
    if (!regName) return alert("이름을 입력해주세요!");
    if (!regDay1 && !regDay2) return alert("최소 1개 이상의 수업을 선택하거나 '미신청'을 눌러주세요.");

    setIsSubmitting(true); // 3. 검증 통과 후 제출 시작! (스위치 ON)
    
    try {
      if (new Date() < REGISTRATION_START_TIME) {
        alert("아직 수강신청 오픈 전입니다! (6월 26일 13:20 오픈)");
        return;
      }

      // 학생 정보 확인 및 생성
      let { data: student } = await supabase.from("students").select("*").eq("student_id", regId).single();
      if (!student) {
        const { data: newStudent, error } = await supabase.from("students").insert([{ student_id: regId, name: regName }]).select().single();
        if (error) return alert("학생 등록 중 오류가 발생했습니다.");
        student = newStudent;
      }

      const updates: any = {};
      const classesToIncrement = [];

      // 15일(수) 1차 검증
      if (regDay1) {
        if (student.day1_class_id) {
          alert("앗! 15일(수) 수업은 이미 신청하셨습니다. 추가 신청할 16일 수업만 선택해주세요.");
          return;
        }
        if (student.is_day1_instructor) {
          alert("15일(수)에는 직접 수업을 진행하셔야 하므로 신청이 불가능합니다.");
          return;
        }
        updates.day1_class_id = Number(regDay1);
        classesToIncrement.push(Number(regDay1));
      }

      // 16일(목) 1차 검증
      if (regDay2) {
        if (student.day2_class_id) {
          alert("앗! 16일(목) 수업은 이미 신청하셨습니다. 추가 신청할 15일 수업만 선택해주세요.");
          return;
        }
        if (student.is_day2_instructor) {
          alert("16일(목)에는 직접 수업을 진행하셔야 하므로 신청이 불가능합니다.");
          return;
        }
        updates.day2_class_id = Number(regDay2);
        classesToIncrement.push(Number(regDay2));
      }

      // 4. DB 업데이트 실행 전 최신 인원수 가져와서 2차 최종 검증! (초과 신청 차단)
      if (Object.keys(updates).length > 0) {
        for (const cid of classesToIncrement) {
          const { data: latestClass } = await supabase.from("classes").select("current_count, max_capacity, title").eq("id", cid).single();
          if (latestClass && latestClass.current_count >= latestClass.max_capacity) {
            alert(`앗! 방금 전 '${latestClass.title}' 수업이 마감되었습니다 😭\n다른 수업을 선택해주세요.`);
            return;
          }
        }

        // 2차 검증까지 통과 시 내 정보 업데이트
        await supabase.from("students").update(updates).eq("student_id", regId);

        // 수업 인원수 +1 처리
        for (const cid of classesToIncrement) {
          const { data: latestClass } = await supabase.from("classes").select("current_count").eq("id", cid).single();
          if (latestClass) {
            await supabase.from("classes").update({ current_count: latestClass.current_count + 1 }).eq("id", cid);
          }
        }

        alert("🎉 수강신청이 성공적으로 완료되었습니다!");
        setIsRegModalOpen(false);
        
        // 입력값 비워주기
        setRegId(""); setRegName(""); setRegDay1(""); setRegDay2("");
      }
    } catch (e) {
      alert("오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsSubmitting(false); // 5. 성공하든 실패하든 마지막엔 다시 스위치 OFF (버튼 원상복구)
    }
  };

  // ⚠️ 미신청 처리 로직
  const handleOptOut = async () => {
    if (!regId || !regName) return alert("학번과 이름을 입력한 뒤 '미신청'을 눌러주세요!");
    if (confirm("정말 모든 수강신청을 '미신청'으로 제출하시겠습니까? (생활기록부 미기재)")) {
      let { data: student } = await supabase.from("students").select("*").eq("student_id", regId).single();
      if (!student) {
        await supabase.from("students").insert([{ student_id: regId, name: regName }]);
      } else if (student.day1_class_id || student.day2_class_id) {
        return alert("이미 신청한 수업이 있습니다.");
      }
      alert("미신청 처리가 완료되었습니다.");
      setIsRegModalOpen(false);
    }
  };
  
  // 개별 수강신청 로직 (초과 신청 차단 적용)
  const handleRegister = async (cls: any) => {
    if (new Date() < REGISTRATION_START_TIME) {
      alert("아직 수강신청 오픈 전입니다! (6월 26일 13:20 오픈)");
      return;
    }
    
    // 1차: 화면상 인원수 확인
    if (cls.current_count >= cls.max_capacity) {
      alert("앗! 이 수업은 이미 정원이 마감되었어요😥 다른 수업을 찾아볼까요?");
      return;
    }
    
    const inputId = prompt("학번을 입력해주세요 (예: 30101)");
    if (!inputId) return;
    const inputName = prompt("이름을 입력해주세요");
    if (!inputName) return;

    let { data: student } = await supabase.from("students").select("*").eq("student_id", inputId).single();
    if (!student) {
      const { data: newStudent, error } = await supabase.from("students").insert([{ student_id: inputId, name: inputName }]).select().single();
      if (error) return alert("학생 등록 중 오류가 발생했습니다.");
      student = newStudent;
    }

    const isDay1 = cls.class_date === 15;
    if (isDay1 && student.is_day1_instructor) return alert("15일(수)에는 직접 수업을 진행하셔야 합니다!");
    if (!isDay1 && student.is_day2_instructor) return alert("16일(목)에는 직접 수업을 진행하셔야 합니다!");
    if (isDay1 && student.day1_class_id) return alert("이미 15일에 신청한 수업이 있습니다.");
    if (!isDay1 && student.day2_class_id) return alert("이미 16일에 신청한 수업이 있습니다.");

    // 🚨 2차: 최종 인원수 DB에서 다시 확인 (중복/초과 방지)
    const { data: latestClass } = await supabase.from("classes").select("current_count, max_capacity").eq("id", cls.id).single();
    if (latestClass && latestClass.current_count >= latestClass.max_capacity) {
        return alert("앗! 방금 전 다른 학생이 신청하여 마감되었습니다 😭\n다른 수업을 찾아볼까요?");
    }

    // 검증 통과 시 신청 처리
    const updateField = isDay1 ? { day1_class_id: cls.id } : { day2_class_id: cls.id };
    await supabase.from("students").update(updateField).eq("student_id", inputId);
    
    // 💡 컴퓨터가 안심할 수 있도록 "latestClass가 있을 때만" 실행하라고 감싸줍니다!
    if (latestClass) {
      await supabase.from("classes").update({ current_count: latestClass.current_count + 1 }).eq("id", cls.id);
    }
    
    alert(`🎉 '${cls.title}' 수강신청 완료!`);
    setSelectedClass(null); // 모달 닫기
  };

  // 내 프로필 확인 로직
  const handleCheckMyProfile = async () => {
    if (!studentId) return alert("학번을 입력해주세요!");
    const { data: student } = await supabase.from("students").select("*").eq("student_id", studentId).single();
    if (!student) return alert("등록된 정보가 없습니다. 수강신청을 먼저 진행해주세요!");

    const { data: class1 } = await supabase.from("classes").select("*").eq("id", student.day1_class_id).single();
    const { data: class2 } = await supabase.from("classes").select("*").eq("id", student.day2_class_id).single();
    
    setStudentName(student.name);
    setMyClasses({ day1: class1, day2: class2 });
  };

  // 렌더링 할 수업 목록 (필터 적용)
  const displayClasses = selectedCategory 
    ? classes.filter(c => c.categories && c.categories.includes(selectedCategory))
    : classes;

  return (
    <div className="max-w-md mx-auto relative min-h-screen bg-pink-50 pb-20 font-sans text-gray-800 shadow-xl overflow-hidden">
      
      {/* 1. 상단 헤더 */}
      <header className="flex justify-between items-center p-4 bg-white/80 backdrop-blur-md sticky top-0 z-10 border-b border-pink-100">
        <h1 className="font-extrabold text-xl text-pink-600">Sokcho Girls' High School 🌸</h1>
        
        {/* 👇 버튼을 <a> 태그로 바꾸어 오픈채팅방 주소로 직통 연결합니다! */}
        <a 
          href="https://open.kakao.com/o/sVmh47Ai" // 👈 생성하신 카카오톡 오픈채팅방 주소를 여기에 넣으세요!
          target="_blank" // 새 창(새 탭)으로 열어서 수강신청 화면이 꺼지지 않도록 보호합니다.
          rel="noopener noreferrer" // 새 창을 열 때 보안을 강화해 주는 필수 옵션입니다.
          className="p-2 bg-pink-100 rounded-full text-pink-500 hover:bg-pink-200 transition flex items-center justify-center"
        >
          <Send size={20} />
        </a>
      </header>

{/* 2. 프로필 영역 */}
      <section className="p-5 bg-white">
      <div className="flex items-center gap-6 mb-4">
          {/* 👇 클릭 기능과 마우스 포인터, 애니메이션 추가 */}
          <div 
            onClick={() => setIsStoryOpen(true)}
            className="w-20 h-20 bg-gradient-to-tr from-yellow-300 via-pink-400 to-purple-400 p-1 rounded-full cursor-pointer transform transition-transform hover:scale-105 active:scale-95"
          >
            <div className="w-full h-full bg-white rounded-full flex items-center justify-center overflow-hidden border-2 border-white">
              {/* 자홍이 이미지 */}
              <img src="/Gemini_Generated_Image_bguiv6bguiv6bgui.png" alt="자홍이" className="w-full h-full object-cover" 
                   onError={(e) => e.currentTarget.src = "https://via.placeholder.com/80/fdf2f8/db2777?text=Cute"}/>
            </div>
          </div>
          {/* 👇 실수로 지워졌던 통계 영역 복구! */}
          <div className="flex gap-4 text-center flex-1">
            <div className="flex-1"><p className="font-bold text-lg">{classes.length}</p><p className="text-xs text-gray-500">게시물</p></div>
            <div className="flex-1"><p className="font-bold text-lg">200+</p><p className="text-xs text-gray-500">팔로워</p></div>
            <div className="flex-1"><p className="font-bold text-lg">0</p><p className="text-xs text-gray-500">팔로잉</p></div>
          </div>
        </div>

        <div>
          <p className="font-bold text-sm">2026 수업량 유연화 주간 학생 주도형 융합수업 수강신청 ✨</p>
          <p className="text-sm mt-1 whitespace-pre-wrap">
            나만의 시간표를 디자인하다! 🎨{"\n"}
            마음에 드는 수업을 '팔로우' 하세요👇
          </p>
          
          {/* 👇 새로 추가되는 인스타 스타일 프로필 버튼들 */}
          <div className="mt-4 flex gap-2">
            <button onClick={() => setIsRegModalOpen(true)} className="flex-1 bg-pink-500 text-white font-bold py-1.5 rounded-lg shadow-sm hover:bg-pink-600 transition">
              팔로우 (수강신청)
            </button>
            <button onClick={() => setIsProfileModalOpen(true)} className="flex-1 bg-gray-100 text-gray-800 font-bold py-1.5 rounded-lg shadow-sm hover:bg-gray-200 transition">
              내 시간표 보기
            </button>
          </div>
        </div>
      </section>
        
        {/* 3. 하이라이트 영역 시작 */}
<section className="flex gap-4 p-4 overflow-x-auto bg-white border-b border-pink-50 hide-scrollbar">
        {/* 전체보기 버튼 */}
        <div className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer transition-transform hover:scale-105" onClick={() => setSelectedCategory(null)}>
          <div className={`w-16 h-16 rounded-full flex items-center justify-center p-[2px] bg-gradient-to-br from-pink-200 to-purple-200 ${!selectedCategory ? 'ring-2 ring-offset-2 ring-pink-400' : ''}`}>
            <div className="w-full h-full bg-white rounded-full flex items-center justify-center text-2xl shadow-sm">
              🌈
            </div>
          </div>
          <span className={`text-xs font-semibold ${!selectedCategory ? 'text-pink-500' : 'text-gray-400'}`}>전체보기</span>
        </div>

        {/* 개별 카테고리 하이라이트 */}
        {categories.map((cat, idx) => {
          // 과목명에 맞춰 자동으로 이모지와 파스텔 색상을 골라주는 마법의 함수 ✨
          const getStyle = (name: string) => {
            if (name.includes("사회")) return { emoji: "🌍", bg: "from-green-200 to-emerald-100", ring: "ring-emerald-400" };
            if (name.includes("과학")) return { emoji: "🔭", bg: "from-blue-200 to-cyan-100", ring: "ring-blue-400" };
            if (name.includes("보건")) return { emoji: "💊", bg: "from-red-200 to-rose-100", ring: "ring-rose-400" };
            if (name.includes("수학")) return { emoji: "📐", bg: "from-indigo-200 to-purple-100", ring: "ring-indigo-400" };
            if (name.includes("국어")) return { emoji: "📖", bg: "from-orange-200 to-amber-100", ring: "ring-orange-400" };
            if (name.includes("제2") || name.includes("외국어") || name.includes("영어")) return { emoji: "💬", bg: "from-yellow-200 to-orange-100", ring: "ring-yellow-400" };
            if (name.includes("정보") || name.includes("공학") || name.includes("데이터")) return { emoji: "💻", bg: "from-teal-200 to-emerald-100", ring: "ring-teal-400" };
            if (name.includes("예술") || name.includes("체육") || name.includes("미술")) return { emoji: "🎨", bg: "from-pink-200 to-rose-100", ring: "ring-pink-400" };
            return { emoji: "✨", bg: "from-purple-200 to-fuchsia-100", ring: "ring-purple-400" };
          };
          
          const style = getStyle(cat);
          const isSelected = selectedCategory === cat;

          return (
            <div key={idx} className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer transition-transform hover:scale-105" onClick={() => setSelectedCategory(cat)}>
              {/* 인스타 스토리 링 효과 */}
              <div className={`w-16 h-16 rounded-full flex items-center justify-center p-[2px] bg-gradient-to-br ${style.bg} ${isSelected ? `ring-2 ring-offset-2 ${style.ring}` : ''} transition-all`}>
                {/* 내부 흰색 원 + 이모지 */}
                <div className="w-full h-full bg-white/95 backdrop-blur-sm rounded-full flex items-center justify-center text-2xl shadow-sm">
                  {style.emoji}
                </div>
              </div>
              <span className={`text-xs font-semibold ${isSelected ? 'text-gray-700' : 'text-gray-400'}`}>{cat}</span>
            </div>
          );
        })}
      </section>

      {/* 4. 수업 그리드 */}
      <section className="grid grid-cols-3 gap-1 p-1">
        {displayClasses.map((cls) => {
          const isFull = cls.current_count >= cls.max_capacity;
          
          // 💡 15일과 16일을 구분하는 파스텔톤 색상 설정
          const dateBadgeColor = cls.class_date === 15 
            ? "bg-blue-50 text-blue-500 border-blue-200"   // 15일은 파스텔 블루
            : "bg-teal-50 text-teal-500 border-teal-200";  // 16일은 파스텔 민트

          return (
            <div 
              key={cls.id} 
              onClick={() => setSelectedClass(cls)}
              className={`aspect-square relative cursor-pointer flex flex-col items-center justify-center p-2 text-center transition-all ${isFull ? 'bg-gray-200 opacity-70' : 'bg-purple-50 hover:bg-purple-100'}`}
            >
              {/* 👇 새로 추가된 날짜 뱃지 (왼쪽 상단) */}
              <div className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${dateBadgeColor}`}>
                {cls.class_date}일
              </div>

              {/* 기존 인원수 뱃지 (오른쪽 상단) */}
              <div className="absolute top-1 right-1 bg-white/80 px-1.5 py-0.5 rounded text-[10px] font-bold text-purple-600 shadow-sm">
                {cls.current_count}/{cls.max_capacity}
              </div>
              
              <span className="text-4xl mb-2 filter drop-shadow-md">{cls.emoji}</span>
              <p className="text-xs font-bold line-clamp-2 leading-tight break-keep">{cls.title}</p>
              
              {isFull && <div className="absolute inset-0 bg-black/10 flex items-center justify-center z-10"><span className="bg-red-500 text-white text-xs px-2 py-1 rounded font-bold rotate-12">마감</span></div>}
            </div>
          );
        })}
      </section>

      {/* 5. 바텀 네비게이션 */}
      <nav className="fixed bottom-0 max-w-md w-full bg-white border-t border-pink-100 flex justify-around items-center p-2 z-[60] pb-safe shadow-[0_-10px_20px_-10px_rgba(0,0,0,0.05)]">
        <button onClick={() => {setSelectedClass(null); setIsProfileModalOpen(false);}} className="text-gray-400 hover:text-pink-500 p-2 transition-colors">
          <Home size={28} />
        </button>
        
        {/* 🔄 터치 영역 & 피드백이 완벽하게 강화된 새로고침 버튼 */}
        <div className="relative -mt-10 z-[70]">
          <button 
            onClick={async () => {
              await fetchData();
              // 빙글 도는 애니메이션을 감상할 수 있도록 아주 짧은 딜레이 후 알림 띄우기
              setTimeout(() => {
                alert("최신 데이터로 새로고침 되었습니다! 🔄");
              }, 150);
            }} 
            className="flex items-center justify-center text-white bg-pink-400 w-16 h-16 rounded-full shadow-[0_8px_20px_rgba(244,114,182,0.4)] border-4 border-white hover:bg-pink-500 active:rotate-180 active:scale-90 transition-all duration-300 cursor-pointer"
          >
            <RefreshCw size={26} />
          </button>
        </div>
        
        <button onClick={() => setIsProfileModalOpen(true)} className="text-gray-400 hover:text-pink-500 p-2 transition-colors">
          <User size={28} />
        </button>
      </nav>
{/* 📝 통합 수강신청 모달 (사진 디자인 완벽 반영) */}
{isRegModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 relative animate-fade-in shadow-2xl h-[85vh] overflow-y-auto hide-scrollbar">
            <button onClick={() => setIsRegModalOpen(false)} className="absolute top-4 right-4 text-gray-400 bg-gray-50 rounded-full p-2 hover:bg-gray-100"><X size={18}/></button>

            <div className="text-center mb-6 mt-2">
              <span className="text-3xl">📝</span>
              <h2 className="text-xl font-extrabold mt-2 text-gray-800">수강신청</h2>
            </div>

            <div className="space-y-4 text-sm">
              {/* 1. 학번 & 이름 입력 */}
              <div>
                <label className="font-bold text-gray-700 block mb-1">학번 입력</label>
                <input type="text" placeholder="예) 30101" className="w-full border border-pink-200 p-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-400 bg-pink-50/20 placeholder-gray-300" value={regId} onChange={(e) => setRegId(e.target.value)} />
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">이름 입력</label>
                <input type="text" placeholder="예) 김자홍" className="w-full border border-pink-200 p-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-400 bg-pink-50/20 placeholder-gray-300" value={regName} onChange={(e) => setRegName(e.target.value)} />
              </div>

              {/* 🌸 15일(수) 커스텀 드롭다운 */}
              <div className="relative">
                <label className="font-bold text-gray-700 block mb-1.5 ml-1">15일(수) 수업 선택 🌷</label>
                <div 
                  onClick={() => setOpenDropdown(openDropdown === "day1" ? null : "day1")}
                  className={`w-full border-2 p-3.5 rounded-xl flex justify-between items-center cursor-pointer transition-all ${openDropdown === "day1" ? 'border-pink-300 bg-pink-50 ring-4 ring-pink-100/50' : 'border-pink-100 bg-pink-50/70 hover:bg-pink-50'}`}
                >
                  <span className={regDay1 ? "text-gray-800 font-medium" : "text-gray-400"}>
                    {regDay1 ? classes.find(c => String(c.id) === regDay1)?.title : "🎀 수업을 선택해주세요"}
                  </span>
                  <span className="text-pink-400 text-xs">{openDropdown === "day1" ? "▲" : "▼"}</span>
                </div>

                {openDropdown === "day1" && (
                  <div className="absolute z-50 w-full mt-2 bg-white border-2 border-pink-100 rounded-xl shadow-xl max-h-56 overflow-y-auto hide-scrollbar">
                    <div onClick={() => { setRegDay1(""); setOpenDropdown(null); }} className="p-3.5 text-gray-400 hover:bg-pink-50 cursor-pointer border-b border-pink-50/60 text-sm transition-colors">
                      🎀 선택 안함 (초기화)
                    </div>
                    {classes.filter(c => c.class_date === 15).map(c => {
                      const isFull = c.current_count >= c.max_capacity;
                      return (
                        <div 
                          key={c.id}
                          onClick={() => { if(!isFull) { setRegDay1(String(c.id)); setOpenDropdown(null); } }}
                          className={`p-3.5 border-b border-pink-50/60 text-sm transition-colors flex justify-between items-center ${isFull ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : 'text-gray-700 hover:bg-pink-100 hover:text-pink-600 font-medium cursor-pointer'}`}
                        >
                          <span className="break-keep pr-2">{c.title}</span>
                          {isFull && <span className="text-red-400 font-bold shrink-0 text-xs bg-red-50 px-2 py-1 rounded-md">마감 😢</span>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 🌸 16일(목) 커스텀 드롭다운 */}
              <div className="relative">
                <label className="font-bold text-gray-700 block mb-1.5 ml-1">16일(목) 수업 선택 🌷</label>
                <div 
                  onClick={() => setOpenDropdown(openDropdown === "day2" ? null : "day2")}
                  className={`w-full border-2 p-3.5 rounded-xl flex justify-between items-center cursor-pointer transition-all ${openDropdown === "day2" ? 'border-pink-300 bg-pink-50 ring-4 ring-pink-100/50' : 'border-pink-100 bg-pink-50/70 hover:bg-pink-50'}`}
                >
                  <span className={regDay2 ? "text-gray-800 font-medium" : "text-gray-400"}>
                    {regDay2 ? classes.find(c => String(c.id) === regDay2)?.title : "🎀 수업을 선택해주세요"}
                  </span>
                  <span className="text-pink-400 text-xs">{openDropdown === "day2" ? "▲" : "▼"}</span>
                </div>

                {openDropdown === "day2" && (
                  <div className="absolute z-50 w-full mt-2 bg-white border-2 border-pink-100 rounded-xl shadow-xl max-h-56 overflow-y-auto hide-scrollbar">
                    <div onClick={() => { setRegDay2(""); setOpenDropdown(null); }} className="p-3.5 text-gray-400 hover:bg-pink-50 cursor-pointer border-b border-pink-50/60 text-sm transition-colors">
                      🎀 선택 안함 (초기화)
                    </div>
                    {classes.filter(c => c.class_date === 16).map(c => {
                      const isFull = c.current_count >= c.max_capacity;
                      return (
                        <div 
                          key={c.id}
                          onClick={() => { if(!isFull) { setRegDay2(String(c.id)); setOpenDropdown(null); } }}
                          className={`p-3.5 border-b border-pink-50/60 text-sm transition-colors flex justify-between items-center ${isFull ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : 'text-gray-700 hover:bg-pink-100 hover:text-pink-600 font-medium cursor-pointer'}`}
                        >
                          <span className="break-keep pr-2">{c.title}</span>
                          {isFull && <span className="text-red-400 font-bold shrink-0 text-xs bg-red-50 px-2 py-1 rounded-md">마감 😢</span>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 🔘 하단 버튼 영역 */}
              {/* 🔘 하단 버튼 영역 (경고창까지 완벽 복구 버전!) */}
              <div className="pt-4 space-y-3">
                {/* 1. 똑똑한 연타 방지 제출 버튼 */}
                <button 
                  onClick={handleCentralSubmit} 
                  disabled={isSubmitting} // 제출 중일 때 클릭 완전 차단
                  className={`w-full font-bold py-3.5 rounded-xl text-lg shadow-md transition ${
                    isSubmitting ? 'bg-gray-400 text-white cursor-not-allowed' : 'bg-[#f472b6] text-white hover:bg-pink-500'
                  }`}
                >
                  {isSubmitting ? '신청 처리 중... ⏳' : '제출하기 🌸'}
                </button>
                
                {/* 2. 상큼한 노란색 미신청 버튼 🌼 */}
                <button onClick={handleOptOut} className="w-full bg-yellow-300 text-yellow-800 font-bold py-3.5 rounded-xl text-lg shadow-md hover:bg-yellow-400 transition">미신청 🌼</button>

                {/* 3. ⚠️ 미신청 경고창 (안전하게 복구 완료! ✨) */}
                <div className="bg-[#fff1f2] p-4 rounded-xl mt-4 border border-[#ffe4e6]">
                  <p className="text-[#e11d48] font-bold mb-1 text-xs flex items-center gap-1">⚠️ 미신청 안내</p>
                  <p className="text-[#f43f5e] text-[11px] leading-relaxed break-keep">
                    활동에 참여하지 않는 것으로 간주하여 생활기록부에 기재되지 않음. 해당 시간에 문향, 나래관, 체육관에서 자유 활동 가능.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

{/* 수업 상세 바텀시트 */}
{selectedClass && (
        <div className="fixed inset-0 bg-black/60 z-[80] flex items-end justify-center">
        <div className="bg-white w-full max-w-md rounded-t-3xl h-[85vh] flex flex-col relative animate-slide-up">
          <button onClick={() => setSelectedClass(null)} className="absolute top-4 right-4 bg-gray-100 p-2 rounded-full text-gray-500 z-10 hover:bg-gray-200"><X size={20}/></button>
          
          
          {/* 📜 스크롤 되는 내용 영역 */}
          <div className="flex-1 overflow-y-auto p-6 pb-8 hide-scrollbar">
              <div className="text-center mb-6 mt-4">
                <span className="text-6xl drop-shadow-lg inline-block mb-3">{selectedClass.emoji}</span>
                <h2 className="text-2xl font-extrabold text-gray-800 mb-4 break-keep">{selectedClass.title}</h2>
                
                {/* 💡 한 줄 소개를 위로 올려서 말풍선 스타일로 강력하게 강조! */}
                <div className="bg-purple-100 text-purple-700 px-5 py-3 rounded-2xl inline-block font-bold text-sm shadow-sm break-keep border border-purple-200">
                  💡 {selectedClass.catchphrase}
                </div>
              </div>

              <div className="space-y-4 text-sm bg-gray-50 p-4 rounded-2xl mb-6">
                {/* 🗓️ 진행일과 융합 과목을 아래쪽 정보란으로 깔끔하게 이동 */}
                <div className="flex flex-col gap-2 pb-3 border-b border-gray-200">
                  <p><strong className="text-pink-500">🗓️ 진행일:</strong> {selectedClass.class_date}일 (수업량 유연화 주간)</p>
                  <p><strong className="text-pink-500">📚 융합 과목:</strong> {selectedClass.categories}</p>
                </div>
                
                <p><strong className="text-purple-600">🎯 추천 대상:</strong> {selectedClass.target_audience}</p>
                <p><strong className="text-purple-600">🎁 얻어가는 것:</strong> {selectedClass.takeaway}</p>
                <p className="text-blue-500 font-medium pt-1">{selectedClass.hashtags}</p>
              </div>

              <div>
                <h3 className="font-bold text-lg mb-2">🗓️ 수업 흐름도</h3>
                {/* ... (이하 수업 흐름도와 기획팀 코드는 그대로 둡니다) ... */}
              
              
              <div className="mt-6 flex items-start gap-3 bg-pink-50 p-4 rounded-2xl border border-pink-100 shadow-sm">
                <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-lg shadow-sm shrink-0 mt-0.5">
                  👩‍🏫
                </div>
                <div className="flex-1 break-keep">
                  <p className="text-[11px] text-pink-400 font-bold mb-1">기획 및 진행</p>
                  <p className="text-sm font-extrabold text-gray-800 mb-1.5">
                    {selectedClass.team_name}
                  </p>
                  <div className="text-[12px] text-gray-600 space-y-0.5 leading-relaxed">
                    <p><span className="font-semibold text-gray-700">👑 팀장:</span> {selectedClass.leader_info}</p>
                    {selectedClass.members_info && (
                      <p><span className="font-semibold text-gray-700">✨ 팀원:</span> {selectedClass.members_info}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
  
          
          <div className="p-4 pb-8 bg-white border-t border-gray-100 rounded-t-3xl shadow-[0_-15px_20px_-5px_rgba(0,0,0,0.05)]">
            <button 
              onClick={() => {
                if (selectedClass.current_count >= selectedClass.max_capacity) return;
                if (selectedClass.class_date === 15) setRegDay1(String(selectedClass.id));
                if (selectedClass.class_date === 16) setRegDay2(String(selectedClass.id));
                setSelectedClass(null);
                setIsRegModalOpen(true);
              }}
              className={`w-full py-4 rounded-xl font-bold text-lg shadow-md transition-all ${
                selectedClass.current_count >= selectedClass.max_capacity 
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed' 
                : 'bg-pink-500 text-white hover:bg-pink-600'
              }`}
            >
              {selectedClass.current_count >= selectedClass.max_capacity ? '정원 마감 😢' : '팔로우 (이 수업 담기 🌸)'}
            </button>
          </div>
        </div>
      </div>
    )}

    {/* 마이프로필 모달 */}
    {isProfileModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full rounded-2xl p-6 relative">
            <button onClick={() => setIsProfileModalOpen(false)} className="absolute top-4 right-4 text-gray-400"><X size={20}/></button>
            <h2 className="text-xl font-bold mb-4 flex items-center gap-2"><User className="text-pink-500"/> 내 수강 시간표</h2>
            
            <div className="flex gap-2 mb-6">
              <input 
                type="text" placeholder="학번을 입력하세요" 
                className="border p-3 flex-1 rounded-lg bg-gray-50 focus:outline-pink-300"
                value={studentId} onChange={(e) => setStudentId(e.target.value)}
              />
              <button onClick={handleCheckMyProfile} className="bg-pink-500 text-white px-4 py-2 rounded-lg font-bold">확인</button>
            </div>

            {studentName && (
              <div className="bg-purple-50 p-4 rounded-xl space-y-3">
                <p className="font-bold text-center mb-2">{studentName} 학생의 시간표 🎀</p>
                <div className="bg-white p-3 rounded shadow-sm">
                  <span className="text-xs text-gray-500 block mb-1">15일(수) 수업</span>
                  <p className="font-semibold">{myClasses.day1 ? `${myClasses.day1.emoji} ${myClasses.day1.title}` : <span className="text-red-400 text-sm">미신청</span>}</p>
                </div>
                <div className="bg-white p-3 rounded shadow-sm">
                  <span className="text-xs text-gray-500 block mb-1">16일(목) 수업</span>
                  <p className="font-semibold">{myClasses.day2 ? `${myClasses.day2.emoji} ${myClasses.day2.title}` : <span className="text-red-400 text-sm">미신청</span>}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 📸 인스타 스토리 모달 (5초 게이지 포함) */}
      {isStoryOpen && (
        <div className="fixed inset-0 z-[100] bg-[#111] flex flex-col items-center justify-center animate-fade-in">
          {/* CSS 애니메이션 설정 */}
          <style>{`
            @keyframes storyProgress {
              from { width: 0%; }
              to { width: 100%; }
            }
            .animate-story-progress {
              animation: storyProgress 5s linear forwards;
            }
          `}</style>
          
          {/* ⬆️ 헤더 (프로필 & 닫기 버튼) - 화면 맨 위로 딱 붙임! */}
          <div className="absolute top-6 left-0 w-full px-4 flex justify-between items-center z-50">
            <div className="flex items-center gap-2">
              <img src="/Gemini_Generated_Image_bguiv6bguiv6bgui.png" alt="프로필" className="w-8 h-8 rounded-full border border-gray-500 object-cover" />
              <span className="text-white font-bold text-sm drop-shadow-md">속초여고 3학년부</span>
              <span className="text-white/60 text-xs drop-shadow-md">방금 전</span>
            </div>
            <button onClick={() => setIsStoryOpen(false)} className="text-white p-1 hover:bg-white/20 rounded-full transition">
              <X size={24} />
            </button>
          </div>

          {/* 🖼️ 중앙 스토리 이미지 */}
          <img 
            src="/Gemini_Generated_Image_j73afzj73afzj73a.png" /* 👈 선생님께서 쓰시는 실제 파일명으로 바꿔주세요! */
            alt="스토리 이미지" 
            className="w-full max-h-[85vh] object-contain select-none"
          />

          {/* ⬇️ 하단 5초 진행 바 - 화면 맨 아래로 예쁘게 이동! */}
          <div className="absolute bottom-8 left-0 w-full px-4 flex gap-1 z-50">
            <div className="h-1 bg-white/30 rounded-full w-full overflow-hidden shadow-lg">
              <div className="h-full bg-white animate-story-progress"></div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}