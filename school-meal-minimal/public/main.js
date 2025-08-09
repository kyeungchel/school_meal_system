// 전역 변수
let token = null;
let currentUser = null;
let schools = [];
let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth() + 1;

// 날짜 선택 달력용 변수
let pickerCurrentYear = new Date().getFullYear();
let pickerCurrentMonth = new Date().getMonth() + 1;

// 현재 선택된 상세 정보용 변수
let selectedDetailDate = null;
let selectedDetailSchool = null;

// 페이지 로드 시 초기화
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 애플리케이션 시작');
    initializeApp();
});

// 앱 초기화
async function initializeApp() {
    try {
        // 토큰 확인
        token = localStorage.getItem('token');
        const userStr = localStorage.getItem('user');
        
        if (!token || !userStr) {
            console.log('❌ 토큰 또는 사용자 정보 없음, 로그인 페이지로 리다이렉트');
            window.location.href = '/login.html';
            return;
        }

        // 토큰 유효성 검증
        try {
            const testResponse = await fetch('/api/stats', {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                }
            });
            
            if (testResponse.status === 401 || testResponse.status === 403) {
                console.log('❌ 토큰이 유효하지 않음, 로그인 페이지로 리다이렉트');
                logout();
                return;
            }
        } catch (tokenError) {
            console.error('토큰 검증 중 오류:', tokenError);
            logout();
            return;
        }

        currentUser = JSON.parse(userStr);
        document.getElementById('userName').textContent = currentUser.name || currentUser.username;
        
        // 데이터 로드
        await loadSchools();
        await loadStats();
        await loadCalendar();
        await loadChangeHistory();
        
        // 이벤트 리스너 등록
        setupEventListeners();
        
        console.log('✅ 애플리케이션 초기화 완료');
        
    } catch (error) {
        console.error('❌ 초기화 오류:', error);
        logout();
    }
}

// 이벤트 리스너 설정
function setupEventListeners() {
    // 파일 업로드 이벤트
    const fileUpload = document.getElementById('fileUpload');
    const fileInput = document.getElementById('fileInput');
    
    fileUpload.addEventListener('click', () => fileInput.click());
    
    fileUpload.addEventListener('dragover', (e) => {
        e.preventDefault();
        fileUpload.classList.add('dragover');
    });
    
    fileUpload.addEventListener('dragleave', () => {
        fileUpload.classList.remove('dragover');
    });
    
    fileUpload.addEventListener('drop', (e) => {
        e.preventDefault();
        fileUpload.classList.remove('dragover');
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            fileInput.files = files;
            updateFileName(files[0].name);
        }
    });
    
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            updateFileName(e.target.files[0].name);
        }
    });
    
    // 업로드 폼 제출
    document.getElementById('uploadForm').addEventListener('submit', handleFileUpload);
    
    // 학교 필터 변경
    document.getElementById('schoolFilter').addEventListener('change', loadCalendar);
}

// API 요청 헬퍼
async function apiRequest(url, options = {}) {
    try {
        // 토큰이 없으면 로그인 페이지로 리다이렉트
        if (!token) {
            console.log('❌ 토큰이 없습니다. 로그인 페이지로 이동');
            logout();
            return null;
        }

        const config = {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        };
        
        const response = await fetch(url, config);
        
        if (response.status === 401 || response.status === 403) {
            console.log('❌ 토큰 인증 실패 또는 만료, 로그아웃');
            const errorData = await response.json().catch(() => ({}));
            console.log('인증 오류 상세:', errorData);
            logout();
            return null;
        }
        
        return await response.json();
    } catch (error) {
        console.error('API 요청 오류:', error);
        throw error;
    }
}

// 탭 전환
function showTab(tabName) {
    // 모든 탭 비활성화
    document.querySelectorAll('.nav-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
    
    // 선택된 탭 활성화
    event.target.classList.add('active');
    document.getElementById(tabName).classList.add('active');
    
    // 탭별 초기화
    switch(tabName) {
        case 'dashboard':
            loadStats();
            loadChangeHistory();
            break;
        case 'schools':
            loadSchoolList();
            break;
        case 'upload':
            loadSchoolOptions();
            showUploadForm(); // 기본적으로 업로드 폼 표시
            break;
        case 'calendar':
            loadCalendar();
            break;
        case 'billing':
            loadBillingOptions();
            break;
        case 'settlement':
            loadSettlementOptions();
            break;
        case 'order-management':
            loadOrderManagementOptions();
            break;
    }
}

// 통계 데이터 로드
async function loadStats() {
    try {
        const stats = await apiRequest('/api/stats');
        
        if (stats) {
            document.getElementById('totalSchools').textContent = stats.totalSchools?.[0]?.count || 0;
            document.getElementById('totalMeals').textContent = stats.totalMeals?.[0]?.count || 0;
            document.getElementById('thisMonthMeals').textContent = stats.thisMonthMeals?.[0]?.count || 0;
        }
    } catch (error) {
        console.error('통계 로드 오류:', error);
    }
}

// 학교 목록 로드
async function loadSchools() {
    try {
        schools = await apiRequest('/api/schools') || [];
        updateSchoolSelects();
    } catch (error) {
        console.error('학교 목록 로드 오류:', error);
        schools = [];
    }
}

// 학교 선택 옵션 업데이트
function updateSchoolSelects() {
    const schoolFilter = document.getElementById('schoolFilter');
    const uploadSchool = document.getElementById('uploadSchool');
    
    [schoolFilter, uploadSchool].forEach(select => {
        if (select) {
            const currentValue = select.value;
            const isFilter = select.id === 'schoolFilter';
            
            select.innerHTML = isFilter ? 
                '<option value="">전체 학교</option>' : 
                '<option value="">학교를 선택하세요</option>';
            
            schools.forEach(school => {
                const option = document.createElement('option');
                option.value = school.id;
                option.textContent = school.name;
                select.appendChild(option);
            });
            
            if (currentValue) select.value = currentValue;
        }
    });
}

// 학교 목록 표시
async function loadSchoolList() {
    const schoolList = document.getElementById('schoolList');
    
    if (schools.length === 0) {
        schoolList.innerHTML = '<p style="text-align: center; color: #718096;">등록된 학교가 없습니다.</p>';
        return;
    }
    
    let html = `
        <table class="table">
            <thead>
                <tr>
                    <th>배달순번</th>
                    <th>학교명</th>
                    <th>코드</th>
                    <th>행정실</th>
                    <th>담당자</th>
                    <th>등록일</th>
                    <th>작업</th>
                </tr>
            </thead>
            <tbody>
    `;
    
    schools.forEach(school => {
        const adminInfo = [];
        if (school.admin_office_phone) adminInfo.push(`📞 ${school.admin_office_phone}`);
        if (school.admin_office_email) adminInfo.push(`📧 ${school.admin_office_email}`);
        
        const managerInfo = [];
        if (school.manager_name) managerInfo.push(`👤 ${school.manager_name}`);
        if (school.manager_phone) managerInfo.push(`📞 ${school.manager_phone}`);
        if (school.manager_email) managerInfo.push(`📧 ${school.manager_email}`);
        
        html += `
            <tr>
                <td>
                    <input type="number" value="${school.delivery_sequence || 0}" 
                           min="0" max="999" 
                           style="width: 60px; padding: 4px; border: 1px solid #cbd5e0; border-radius: 4px; text-align: center;" 
                           onchange="updateDeliverySequence(${school.id}, this.value)"
                           title="배달순번 (0-999)">
                </td>
                <td><strong>${school.name}</strong></td>
                <td>${school.code || '-'}</td>
                <td style="font-size: 0.8rem; line-height: 1.4;">
                    ${adminInfo.length > 0 ? adminInfo.join('<br>') : '-'}
                </td>
                <td style="font-size: 0.8rem; line-height: 1.4;">
                    ${managerInfo.length > 0 ? managerInfo.join('<br>') : '-'}
                </td>
                <td>${new Date(school.created_at).toLocaleDateString()}</td>
                <td>
                    <button class="btn btn-sm btn-secondary" onclick="editSchool(${school.id})" 
                            style="padding: 4px 8px; font-size: 0.8rem;">수정</button>
                </td>
            </tr>
        `;
    });
    
    html += '</tbody></table>';
    schoolList.innerHTML = html;
}

// 배달순번 업데이트
async function updateDeliverySequence(schoolId, deliverySequence) {
    try {
        const sequence = parseInt(deliverySequence);
        if (isNaN(sequence) || sequence < 0 || sequence > 999) {
            showMessage('배달순번은 0-999 사이의 숫자여야 합니다', 'error');
            return;
        }
        
        const result = await apiRequest(`/api/schools/${schoolId}/delivery-sequence`, {
            method: 'PUT',
            body: JSON.stringify({ deliverySequence: sequence })
        });
        
        if (result) {
            showMessage('배달순번이 업데이트되었습니다', 'success');
            // 학교 목록 새로고침
            await loadSchools();
            loadSchoolList();
        }
    } catch (error) {
        console.error('배달순번 업데이트 오류:', error);
        showMessage('배달순번 업데이트에 실패했습니다', 'error');
    }
}

// 학교 추가
function addSchool() {
    // 학교 추가 모달 표시
    document.getElementById('addSchoolModal').style.display = 'block';
}

// 학교 수정
function editSchool(schoolId) {
    const school = schools.find(s => s.id === schoolId);
    if (!school) {
        showMessage('학교 정보를 찾을 수 없습니다', 'error');
        return;
    }
    
    // 수정 모달 생성 및 표시
    const modalHtml = `
        <div id="editSchoolModal" class="modal" style="display: block;">
            <div class="modal-content">
                <div class="modal-header">
                    <h3>학교 정보 수정</h3>
                    <span class="close" onclick="closeEditSchoolModal()">&times;</span>
                </div>
                <div class="modal-body">
                    <form id="editSchoolForm">
                        <div class="form-group">
                            <label class="form-label">학교명 *</label>
                            <input type="text" id="editSchoolName" class="form-control" value="${school.name}" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">코드</label>
                            <input type="text" id="editSchoolCode" class="form-control" value="${school.code || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">행정실 전화번호</label>
                            <input type="text" id="editAdminPhone" class="form-control" value="${school.admin_office_phone || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">행정실 이메일</label>
                            <input type="email" id="editAdminEmail" class="form-control" value="${school.admin_office_email || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">담당자명</label>
                            <input type="text" id="editManagerName" class="form-control" value="${school.manager_name || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">담당자 전화번호</label>
                            <input type="text" id="editManagerPhone" class="form-control" value="${school.manager_phone || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">담당자 이메일</label>
                            <input type="email" id="editManagerEmail" class="form-control" value="${school.manager_email || ''}">
                        </div>
                        <div class="form-group">
                            <label class="form-label">배달순번</label>
                            <input type="number" id="editDeliverySequence" class="form-control" 
                                   value="${school.delivery_sequence || 0}" min="0" max="999">
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" onclick="closeEditSchoolModal()">취소</button>
                            <button type="submit" class="btn btn-primary">수정 저장</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `;
    
    // 기존 모달이 있으면 제거
    const existingModal = document.getElementById('editSchoolModal');
    if (existingModal) {
        existingModal.remove();
    }
    
    // 새 모달 추가
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    
    // 폼 제출 이벤트 등록
    document.getElementById('editSchoolForm').addEventListener('submit', (e) => {
        e.preventDefault();
        updateSchool(schoolId);
    });
}

// 학교 정보 업데이트
async function updateSchool(schoolId) {
    try {
        const formData = {
            name: document.getElementById('editSchoolName').value.trim(),
            code: document.getElementById('editSchoolCode').value.trim(),
            admin_office_phone: document.getElementById('editAdminPhone').value.trim(),
            admin_office_email: document.getElementById('editAdminEmail').value.trim(),
            manager_name: document.getElementById('editManagerName').value.trim(),
            manager_phone: document.getElementById('editManagerPhone').value.trim(),
            manager_email: document.getElementById('editManagerEmail').value.trim(),
            delivery_sequence: parseInt(document.getElementById('editDeliverySequence').value) || 0
        };
        
        if (!formData.name) {
            showMessage('학교명을 입력해주세요', 'error');
            return;
        }
        
        const result = await apiRequest(`/api/schools/${schoolId}`, {
            method: 'PUT',
            body: JSON.stringify(formData)
        });
        
        if (result) {
            showMessage('학교 정보가 수정되었습니다', 'success');
            closeEditSchoolModal();
            await loadSchools();
            loadSchoolList();
        }
    } catch (error) {
        console.error('학교 수정 오류:', error);
        showMessage('학교 정보 수정에 실패했습니다', 'error');
    }
}

// 수정 모달 닫기
function closeEditSchoolModal() {
    const modal = document.getElementById('editSchoolModal');
    if (modal) {
        modal.remove();
    }
}

// 학교 옵션 로드 (업로드용)
function loadSchoolOptions() {
    updateSchoolSelects();
    // 필터 학교 옵션도 업데이트
    const filterSchool = document.getElementById('filterSchool');
    if (filterSchool) {
        filterSchool.innerHTML = '<option value="">전체 학교</option>';
        schools.forEach(school => {
            const option = document.createElement('option');
            option.value = school.id;
            option.textContent = school.name;
            filterSchool.appendChild(option);
        });
    }
}

// 업로드 폼 표시
function showUploadForm() {
    document.getElementById('uploadFormSection').style.display = 'block';
    document.getElementById('dataListSection').style.display = 'none';
    document.getElementById('backupListSection').style.display = 'none';
    
    // 버튼 상태 변경
    resetDataManagementButtons();
    document.getElementById('showUploadBtn').classList.add('btn-primary');
    document.getElementById('showUploadBtn').classList.remove('btn-secondary');
}

// 데이터 관리 버튼 상태 리셋
function resetDataManagementButtons() {
    ['showUploadBtn', 'showDataListBtn', 'showBackupBtn'].forEach(id => {
        const btn = document.getElementById(id);
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-secondary');
    });
}

// 데이터 목록 표시
function showDataList() {
    document.getElementById('uploadFormSection').style.display = 'none';
    document.getElementById('dataListSection').style.display = 'block';
    document.getElementById('backupListSection').style.display = 'none';
    
    // 버튼 상태 변경
    resetDataManagementButtons();
    document.getElementById('showDataListBtn').classList.add('btn-primary');
    document.getElementById('showDataListBtn').classList.remove('btn-secondary');
    
    loadDataList();
}

// 백업 목록 표시
function showBackupList() {
    document.getElementById('uploadFormSection').style.display = 'none';
    document.getElementById('dataListSection').style.display = 'none';
    document.getElementById('backupListSection').style.display = 'block';
    
    // 버튼 상태 변경
    resetDataManagementButtons();
    document.getElementById('showBackupBtn').classList.add('btn-primary');
    document.getElementById('showBackupBtn').classList.remove('btn-secondary');
    
    loadBackupList();
}

// 업로드된 데이터 목록 로드
async function loadDataList() {
    const dataListContent = document.getElementById('dataListContent');
    const schoolId = document.getElementById('filterSchool').value;
    const date = document.getElementById('filterDate').value;
    
    try {
        dataListContent.innerHTML = '<div class="loading">데이터를 불러오는 중...</div>';
        
        let url = '/api/data-uploads';
        const params = new URLSearchParams();
        if (schoolId) params.append('schoolId', schoolId);
        if (date) params.append('date', date);
        if (params.toString()) url += '?' + params.toString();
        
        const uploads = await apiRequest(url);
        
        if (!uploads || uploads.length === 0) {
            dataListContent.innerHTML = '<p style="text-align: center; color: #718096;">업로드된 데이터가 없습니다.</p>';
            return;
        }
        
        let html = `
            <table class="table">
                <thead>
                    <tr>
                        <th>업로드 날짜/시간</th>
                        <th>학교명</th>
                        <th>파일명</th>
                        <th>데이터 수</th>
                        <th>작업</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        uploads.forEach(upload => {
            html += `
                <tr>
                    <td>${new Date(upload.created_at).toLocaleString()}</td>
                    <td>${upload.school_name}</td>
                    <td>${upload.original_filename || '알 수 없음'}</td>
                    <td>${upload.data_count}개</td>
                    <td>
                        <button class="btn btn-sm btn-danger" 
                                onclick="deleteUploadData(${upload.school_id}, '${upload.upload_timestamp}')"
                                style="padding: 4px 8px; font-size: 0.8rem;">삭제</button>
                    </td>
                </tr>
            `;
        });
        
        html += '</tbody></table>';
        dataListContent.innerHTML = html;
        
    } catch (error) {
        console.error('데이터 목록 로드 오류:', error);
        dataListContent.innerHTML = '<p style="text-align: center; color: #e53e3e;">데이터 목록을 불러오는 중 오류가 발생했습니다.</p>';
    }
}

// 업로드 데이터 삭제
async function deleteUploadData(schoolId, uploadTime) {
    if (!confirm('이 업로드 데이터를 삭제하시겠습니까?\n관련된 모든 수정사항도 함께 삭제됩니다.')) {
        return;
    }
    
    try {
        const result = await apiRequest('/api/data-uploads/delete', {
            method: 'DELETE',
            body: JSON.stringify({ schoolId, uploadTime })
        });
        
        if (result) {
            showMessage('업로드 데이터가 삭제되었습니다', 'success');
            loadDataList(); // 목록 새로고침
        }
    } catch (error) {
        console.error('데이터 삭제 오류:', error);
        showMessage('데이터 삭제에 실패했습니다', 'error');
    }
}

// 백업 목록 로드
async function loadBackupList() {
    const backupListContent = document.getElementById('backupListContent');
    
    try {
        backupListContent.innerHTML = '<div class="loading">백업 목록을 불러오는 중...</div>';
        
        const backups = await apiRequest('/api/backups');
        
        if (!backups || backups.length === 0) {
            backupListContent.innerHTML = '<p style="text-align: center; color: #718096;">백업 파일이 없습니다.</p>';
            return;
        }
        
        let html = `
            <table class="table">
                <thead>
                    <tr>
                        <th>파일명</th>
                        <th>크기</th>
                        <th>생성 시간</th>
                        <th>작업</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        backups.forEach(backup => {
            const typeLabel = backup.type === 'database' ? 
                '<span style="color: #4299e1; font-size: 0.8rem;">[DB]</span>' : 
                '<span style="color: #38a169; font-size: 0.8rem;">[Excel]</span>';
            
            const restoreButton = backup.type === 'database' ? 
                `<button class="btn btn-sm btn-primary" 
                        onclick="restoreBackup('${backup.filename}')"
                        style="padding: 4px 8px; font-size: 0.8rem; margin-right: 4px;">복원</button>` :
                `<button class="btn btn-sm btn-secondary" 
                        disabled 
                        style="padding: 4px 8px; font-size: 0.8rem; margin-right: 4px; opacity: 0.6;">복원불가</button>`;
            
            html += `
                <tr>
                    <td>${typeLabel} ${backup.filename}</td>
                    <td>${backup.formatted_size}</td>
                    <td>${new Date(backup.created).toLocaleString()}</td>
                    <td>
                        <button class="btn btn-sm btn-success" 
                                onclick="downloadBackup('${backup.filename}')"
                                style="padding: 4px 8px; font-size: 0.8rem; margin-right: 4px;">다운로드</button>
                        ${restoreButton}
                        <button class="btn btn-sm btn-danger" 
                                onclick="deleteBackup('${backup.filename}')"
                                style="padding: 4px 8px; font-size: 0.8rem;">삭제</button>
                    </td>
                </tr>
            `;
        });
        
        html += '</tbody></table>';
        backupListContent.innerHTML = html;
        
    } catch (error) {
        console.error('백업 목록 로드 오류:', error);
        backupListContent.innerHTML = '<p style="text-align: center; color: #e53e3e;">백업 목록을 불러오는 중 오류가 발생했습니다.</p>';
    }
}

// 수동 백업 실행 - 개선된 버전
async function triggerManualBackup() {
    if (!confirm('수동 백업을 실행하시겠습니까?\n\n📋 현재 데이터를 백업 파일로 생성합니다.')) {
        return;
    }
    
    try {
        showMessage('백업을 실행 중입니다... 잠시 기다려주세요.', 'info');
        
        const result = await apiRequest('/api/backup/manual', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (result && result.success) {
            let successMessage = '✅ 백업이 성공적으로 완료되었습니다!';
            if (result.files) {
                const dbFile = result.files.database || '';
                const excelFile = result.files.excel || '';
                successMessage += `\n\n📁 생성된 파일:\n• ${dbFile} (복원 가능)\n• ${excelFile} (Excel 보기용)`;
            }
            if (result.timestamp) {
                successMessage += `\n⏰ 백업 시간: ${new Date(result.timestamp).toLocaleString()}`;
            }
            
            showMessage(successMessage, 'success');
            
            // 목록 새로고침 (백업 파일 목록 업데이트)
            setTimeout(() => {
                loadBackupList();
            }, 1500); // 1.5초 후 새로고침
            
        } else {
            throw new Error(result?.error || '백업 처리 중 알 수 없는 오류가 발생했습니다.');
        }
        
    } catch (error) {
        console.error('❌ 수동 백업 오류:', error);
        
        let errorMessage = '백업 실행에 실패했습니다.';
        if (error.message && error.message.includes('로그인')) {
            errorMessage = '인증이 만료되었습니다. 로그인을 다시 해주세요.';
            // 토큰 만료시 로그아웃 처리
            setTimeout(() => {
                logout();
            }, 2000);
        } else if (error.message) {
            errorMessage += `\n오류 내용: ${error.message}`;
        }
        
        showMessage(errorMessage, 'error');
    }
}

// 백업 파일 다운로드
async function downloadBackup(filename) {
    try {
        const url = `/api/backup/download/${encodeURIComponent(filename)}?token=${token}`;
        
        // 새 창에서 다운로드
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        showMessage('백업 파일 다운로드가 시작되었습니다', 'success');
    } catch (error) {
        console.error('백업 다운로드 오류:', error);
        showMessage('백업 다운로드에 실패했습니다', 'error');
    }
}

// 백업 파일 삭제
async function deleteBackup(filename) {
    if (!confirm(`백업 파일 "${filename}"을 삭제하시겠습니까?`)) {
        return;
    }
    
    try {
        const result = await apiRequest('/api/backup/delete', {
            method: 'DELETE',
            body: JSON.stringify({ filename })
        });
        
        if (result) {
            showMessage('백업 파일이 삭제되었습니다', 'success');
            loadBackupList(); // 목록 새로고침
        }
    } catch (error) {
        console.error('백업 삭제 오류:', error);
        showMessage('백업 파일 삭제에 실패했습니다', 'error');
    }
}

// 백업 파일 복원 - 개선된 오류 처리
async function restoreBackup(filename) {
    if (!confirm(`백업 파일 "${filename}"로 데이터를 복원하시겠습니까?\n\n⚠️ 주의: 현재 데이터는 모두 백업 파일로 교체됩니다.\n현재 데이터는 자동으로 백업됩니다.`)) {
        return;
    }
    
    try {
        showMessage('데이터 복원 중입니다... 잠시 기다려주세요.\n\n⏳ 이 과정은 1-2분 소요될 수 있습니다.', 'info');
        
        // 복원 요청 - 더 긴 타임아웃과 세밀한 오류 처리
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 120000); // 2분 타임아웃
        
        const response = await fetch('/api/backup/restore', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ filename }),
            signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        
        console.log('복원 API 응답 상태:', response.status);
        
        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            console.error('복원 API 오류:', response.status, errorData);
            
            // 401/403 오류 처리 개선
            if (response.status === 401 || response.status === 403) {
                // 복원 과정에서의 인증 오류는 다르게 처리
                showMessage(`인증 오류가 발생했습니다.\n오류 내용: ${errorData.error || '알 수 없는 인증 오류'}\n\n잠시 후 다시 시도해보세요.`, 'error');
                
                // 5초 후에만 로그아웃 (사용자가 취소할 수 있도록)
                const logoutTimer = setTimeout(() => {
                    if (confirm('인증이 만료된 것 같습니다. 다시 로그인하시겠습니까?')) {
                        logout();
                    }
                }, 5000);
                
                return;
            }
            
            throw new Error(`복원 실패 (${response.status}): ${errorData.error || '알 수 없는 오류'}`);
        }
        
        const result = await response.json();
        console.log('복원 결과:', result);
        
        if (result && result.success) {
            let successMessage = `✅ 백업 파일 "${filename}"로 복원이 완료되었습니다!`;
            
            if (result.currentBackup) {
                successMessage += `\n\n💾 현재 데이터는 "${result.currentBackup}"로 안전하게 백업되었습니다.`;
            }
            
            if (result.restoreResults) {
                const successCount = Object.values(result.restoreResults).filter(r => r.status === 'success').length;
                successMessage += `\n\n📊 복원된 테이블: ${successCount}개`;
            }
            
            successMessage += '\n\n🔄 페이지를 새로고침합니다...';
            
            showMessage(successMessage, 'success');
            
            // 3초 후 페이지 새로고침
            setTimeout(() => {
                location.reload();
            }, 3000);
            
        } else {
            throw new Error(result?.error || '복원에 실패했습니다.');
        }
        
    } catch (error) {
        console.error('❌ 백업 복원 오류:', error);
        
        if (error.name === 'AbortError') {
            showMessage('복원 요청이 시간 초과되었습니다.\n큰 백업 파일의 경우 시간이 더 오래 걸릴 수 있습니다.\n잠시 후 다시 시도해보세요.', 'error');
        } else {
            showMessage(`백업 파일 복원에 실패했습니다.\n\n오류 내용: ${error.message}`, 'error');
        }
    }
}

// 파일명 업데이트
function updateFileName(fileName) {
    document.getElementById('fileName').textContent = `선택된 파일: ${fileName}`;
}

// 파일 업로드 처리
async function handleFileUpload(e) {
    e.preventDefault();
    
    const schoolId = document.getElementById('uploadSchool').value;
    const fileInput = document.getElementById('fileInput');
    const file = fileInput.files[0];
    
    if (!schoolId) {
        showMessage('error', '학교를 선택해주세요.');
        return;
    }
    
    if (!file) {
        showMessage('error', '파일을 선택해주세요.');
        return;
    }
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('schoolId', schoolId);
    
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.textContent = '업로드 중...';
    submitBtn.disabled = true;
    
    try {
        const response = await fetch('/api/upload', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            },
            body: formData
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showMessage('success', result.message);
            
            // 폼 리셋
            e.target.reset();
            document.getElementById('fileName').textContent = '';
            
            // 통계 업데이트
            await loadStats();
        } else {
            showMessage('error', result.error || '업로드에 실패했습니다.');
        }
    } catch (error) {
        console.error('파일 업로드 오류:', error);
        showMessage('error', '파일 업로드 중 오류가 발생했습니다.');
    } finally {
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
    }
}

// 메시지 표시
function showMessage(type, message) {
    const uploadResult = document.getElementById('uploadResult');
    uploadResult.innerHTML = `<div class="message ${type}">${message}</div>`;
    
    // 3초 후 메시지 자동 제거
    setTimeout(() => {
        if (uploadResult.innerHTML.includes(message)) {
            uploadResult.innerHTML = '';
        }
    }, 3000);
}

// 달력 로드
async function loadCalendar() {
    const schoolId = document.getElementById('schoolFilter')?.value || '';
    const unorderedOnly = document.getElementById('unorderedFilter')?.checked || false;
    
    try {
        let apiUrl = `/api/meals?schoolId=${schoolId}&year=${currentYear}&month=${currentMonth}`;
        if (unorderedOnly) {
            apiUrl += '&unorderedOnly=true';
        }
        
        console.log('📅 달력 로드 API 호출:', apiUrl);
        console.log('🔍 미발주 필터 상태:', unorderedOnly);
        
        const meals = await apiRequest(apiUrl) || [];
        console.log('📊 로드된 급식 데이터:', meals.length, '건');
        
        if (unorderedOnly && meals.length > 0) {
            console.log('📊 미발주 샘플 데이터:', meals.slice(0, 3));
        }
        
        renderCalendar(meals);
        updateCurrentMonthDisplay();
    } catch (error) {
        console.error('달력 로드 오류:', error);
        document.getElementById('calendarView').innerHTML = '<div class="loading">달력 로드 중 오류가 발생했습니다.</div>';
    }
}

// 달력 렌더링
function renderCalendar(meals) {
    const calendarView = document.getElementById('calendarView');
    const firstDay = new Date(currentYear, currentMonth - 1, 1);
    const lastDay = new Date(currentYear, currentMonth, 0);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - firstDay.getDay());
    
    let html = `
        <div class="calendar-header">일</div>
        <div class="calendar-header">월</div>
        <div class="calendar-header">화</div>
        <div class="calendar-header">수</div>
        <div class="calendar-header">목</div>
        <div class="calendar-header">금</div>
        <div class="calendar-header">토</div>
    `;
    
    // 6주간 표시
    for (let week = 0; week < 6; week++) {
        for (let day = 0; day < 7; day++) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + (week * 7) + day);
            
            const isCurrentMonth = date.getMonth() === currentMonth - 1;
            const isToday = date.toDateString() === new Date().toDateString();
            
            // 로컬 날짜 문자열 생성 (타임존 문제 해결)
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const dayNum = String(date.getDate()).padStart(2, '0');
            const dateStr = `${year}-${month}-${dayNum}`;
            
            // 해당 날짜의 급식 데이터 (검수예정일자 기준)
            const dayMeals = meals.filter(meal => meal.inspection_date === dateStr);
            
            // 디버그 로그 (첫 번째 날짜만)
            if (week === 0 && day === 0 && meals.length > 0) {
                console.log(`📅 달력 렌더링 디버그 - 첫번째 데이터: 검수예정일자=${meals[0].inspection_date}, 급식일자=${meals[0].meal_date}`);
                console.log(`📅 생성된 dateStr: ${dateStr}, 일치하는 데이터 수: ${dayMeals.length}`);
            }
            
            let dayClasses = 'calendar-day';
            if (isToday) dayClasses += ' today';
            
            let mealsHtml = '';
            dayMeals.slice(0, 3).forEach(meal => { // 최대 3개만 표시
                mealsHtml += `<div class="meal-item" title="${meal.food_item}">${meal.food_item}</div>`;
            });
            
            if (dayMeals.length > 3) {
                mealsHtml += `<div class="meal-item">+${dayMeals.length - 3}개 더</div>`;
            }
            
            html += `
                <div class="${dayClasses}" onclick="showDayDetails('${dateStr}')" data-date="${dateStr}">
                    <div class="day-number">${date.getDate()}</div>
                    ${mealsHtml}
                </div>
            `;
        }
    }
    
    calendarView.innerHTML = html;
}

// 현재 월 표시 업데이트
function updateCurrentMonthDisplay() {
    const monthNames = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
    const currentMonthEl = document.getElementById('currentMonth');
    if (currentMonthEl) {
        currentMonthEl.textContent = `${currentYear}년 ${monthNames[currentMonth - 1]}`;
    }
}

// 월 변경
function changeMonth(delta) {
    currentMonth += delta;
    
    if (currentMonth > 12) {
        currentYear++;
        currentMonth = 1;
    } else if (currentMonth < 1) {
        currentYear--;
        currentMonth = 12;
    }
    
    loadCalendar();
}

// 전역 변수 (모달용)
let currentModalDate = '';
let currentModalMeals = [];
let changedItems = new Set();

// 날짜별 상세 정보 표시 (새 모달 사용)
async function showDayDetails(dateStr) {
    try {
        // 이전 선택된 날짜 스타일 제거
        document.querySelectorAll('.calendar-day.selected').forEach(day => {
            day.classList.remove('selected');
        });
        
        // 현재 선택된 날짜 스타일 추가
        const selectedDay = document.querySelector(`[data-date="${dateStr}"]`);
        if (selectedDay) {
            selectedDay.classList.add('selected');
        }
        
        currentModalDate = dateStr;
        
        const schoolId = document.getElementById('schoolFilter')?.value || '';
        const meals = await apiRequest(`/api/meals?schoolId=${schoolId}&year=${currentYear}&month=${currentMonth}`) || [];
        currentModalMeals = meals.filter(meal => meal.inspection_date === dateStr);
        
        // 전역 변수에 현재 선택된 날짜와 학교 정보 저장
        selectedDetailDate = dateStr;
        const schoolFilter = document.getElementById('schoolFilter');
        if (schoolFilter && schoolFilter.selectedIndex > 0) {
            selectedDetailSchool = schoolFilter.options[schoolFilter.selectedIndex].text;
        } else {
            // 전체 학교가 선택된 경우 첫 번째 학교명 사용
            if (currentModalMeals.length > 0) {
                selectedDetailSchool = currentModalMeals[0].school_name || '알 수 없는 학교';
            } else {
                selectedDetailSchool = '알 수 없는 학교';
            }
        }
        
        // 날짜 포맷팅
        const dateParts = dateStr.split('-');
        const year = parseInt(dateParts[0]);
        const month = parseInt(dateParts[1]);
        const day = parseInt(dateParts[2]);
        const formattedDate = `${year}년 ${month}월 ${day}일`;
        
        document.getElementById('modalTitle').textContent = `${formattedDate} 발주 상세`;
        
        // 제품 목록 렌더링
        renderProductList();
        
        // 모달 표시
        document.getElementById('detailModal').style.display = 'block';
        
        // 기존 카드 숨기기
        document.getElementById('dayDetailsCard').style.display = 'none';
        
    } catch (error) {
        console.error('날짜별 상세 정보 로드 오류:', error);
        showModalAlert('error', '상세 정보를 불러오는 중 오류가 발생했습니다.');
    }
}

// 제품 목록 렌더링
function renderProductList() {
    const productList = document.getElementById('productList');
    
    if (currentModalMeals.length === 0) {
        productList.innerHTML = '<p style="text-align: center; color: #718096; padding: 2rem;">이 날짜에는 등록된 제품이 없습니다.</p>';
        return;
    }
    
    let html = '';
    currentModalMeals.forEach((meal, index) => {
        const isChanged = changedItems.has(meal.id);
        const productName = meal.product_name || meal.food_item;
        const unitPrice = parseFloat(meal.unit_price || 0);
        const sellingPrice = parseFloat(meal.selling_price || 0);
        const quantity = parseInt(meal.quantity || 0);
        const totalAmount = sellingPrice * quantity;
        const isOrderChecked = meal.order_checked === 1;
        
        // 급식일자 포맷팅
        const mealDateFormatted = meal.meal_date ? new Date(meal.meal_date).toLocaleDateString('ko-KR', {
            year: 'numeric',
            month: 'long', 
            day: 'numeric'
        }) : '';
        
        html += `
            <div class="product-item ${isChanged ? 'changed' : ''}" data-meal-id="${meal.id}">
                <div class="product-header">
                    <div style="display: flex; flex-direction: column; gap: 0.25rem;">
                        <div class="product-name">${meal.food_item}</div>
                        ${mealDateFormatted ? `<div style="font-size: 0.85rem; color: #718096;">급식일자: ${mealDateFormatted}</div>` : ''}
                    </div>
                    <div style="display: flex; gap: 0.5rem;">
                        <div class="product-unit">${meal.unit_info || ''}</div>
                        <div class="meal-type-tag ${getMealTypeClass(meal.meal_type || '기타')}">${meal.meal_type || '기타'}</div>
                    </div>
                </div>
                
                <div class="product-form">
                    <div class="form-field">
                        <label>제품실명</label>
                        <input type="text" 
                               value="${productName}" 
                               onchange="markAsChanged(${meal.id})" 
                               data-field="product_name">
                    </div>
                    
                    <div class="form-field">
                        <label>수량</label>
                        <div class="quantity-controls">
                            <button type="button" class="quantity-btn" onclick="changeQuantity(${meal.id}, -1)">-</button>
                            <input type="number" 
                                   class="quantity-input" 
                                   value="${quantity}" 
                                   min="0" 
                                   onchange="markAsChanged(${meal.id})" 
                                   data-field="quantity">
                            <button type="button" class="quantity-btn" onclick="changeQuantity(${meal.id}, 1)">+</button>
                        </div>
                    </div>
                    
                    <div class="form-field">
                        <label>원가</label>
                        <input type="number" 
                               value="${unitPrice}" 
                               min="0" 
                               step="0.01" 
                               onchange="markAsChanged(${meal.id})" 
                               data-field="unit_price">
                    </div>
                    
                    <div class="form-field">
                        <label>판매가</label>
                        <input type="number" 
                               value="${sellingPrice}" 
                               min="0" 
                               step="0.01" 
                               onchange="markAsChanged(${meal.id}); updateTotal(${meal.id})" 
                               data-field="selling_price">
                    </div>
                    
                    <div class="form-field">
                        <label>합계</label>
                        <input type="number" 
                               value="${totalAmount.toFixed(2)}" 
                               readonly 
                               style="background-color: #f7fafc; color: #4a5568; font-weight: 600;"
                               data-field="total_amount">
                    </div>
                </div>
                
                <div class="order-checkbox">
                    <input type="checkbox" 
                           ${isOrderChecked ? 'checked' : ''} 
                           onchange="markAsChanged(${meal.id})" 
                           data-field="order_checked">
                    <label>발주</label>
                </div>
            </div>
        `;
    });
    
    productList.innerHTML = html;
}

// 수량 변경
function changeQuantity(mealId, delta) {
    const productItem = document.querySelector(`[data-meal-id="${mealId}"]`);
    const quantityInput = productItem.querySelector('[data-field="quantity"]');
    const currentValue = parseInt(quantityInput.value) || 0;
    const newValue = Math.max(0, currentValue + delta);
    
    quantityInput.value = newValue;
    markAsChanged(mealId);
    updateTotal(mealId);
}

// 합계 업데이트
function updateTotal(mealId) {
    const productItem = document.querySelector(`[data-meal-id="${mealId}"]`);
    const quantityInput = productItem.querySelector('[data-field="quantity"]');
    const sellingPriceInput = productItem.querySelector('[data-field="selling_price"]');
    const totalAmountInput = productItem.querySelector('[data-field="total_amount"]');
    
    const quantity = parseInt(quantityInput.value) || 0;
    const sellingPrice = parseFloat(sellingPriceInput.value) || 0;
    const total = quantity * sellingPrice;
    
    totalAmountInput.value = total.toFixed(2);
}

// 변경 표시
function markAsChanged(mealId) {
    changedItems.add(mealId);
    const productItem = document.querySelector(`[data-meal-id="${mealId}"]`);
    productItem.classList.add('changed');
    productItem.style.borderLeftColor = '#f56565';
}

// 모든 변경사항 저장
async function saveAllChanges() {
    if (changedItems.size === 0) {
        showModalAlert('error', '변경된 항목이 없습니다.');
        return;
    }
    
    // 발주 체크 검증
    const validationErrors = [];
    
    changedItems.forEach(mealId => {
        const productItem = document.querySelector(`[data-meal-id="${mealId}"]`);
        const productName = productItem.querySelector('[data-field="product_name"]').value.trim();
        const unitPrice = parseFloat(productItem.querySelector('[data-field="unit_price"]').value || 0);
        const sellingPrice = parseFloat(productItem.querySelector('[data-field="selling_price"]').value || 0);
        const totalAmount = parseFloat(productItem.querySelector('[data-field="total_amount"]').value || 0);
        const orderChecked = productItem.querySelector('[data-field="order_checked"]').checked;
        
        if (orderChecked) {
            if (!productName) validationErrors.push('제품실명이 입력되지 않은 항목이 있습니다.');
            if (unitPrice <= 0) validationErrors.push('원가가 입력되지 않은 항목이 있습니다.');
            if (sellingPrice <= 0) validationErrors.push('판매가가 입력되지 않은 항목이 있습니다.');
            if (totalAmount <= 0) validationErrors.push('합계가 계산되지 않은 항목이 있습니다.');
        }
    });
    
    if (validationErrors.length > 0) {
        showModalAlert('error', validationErrors.join('<br>'));
        return;
    }
    
    const saveBtn = document.querySelector('.save-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = '저장 중...';
    
    try {
        let savedCount = 0;
        
        for (const mealId of changedItems) {
            const productItem = document.querySelector(`[data-meal-id="${mealId}"]`);
            const data = {
                product_name: productItem.querySelector('[data-field="product_name"]').value.trim(),
                quantity: parseInt(productItem.querySelector('[data-field="quantity"]').value) || 0,
                unit_price: parseFloat(productItem.querySelector('[data-field="unit_price"]').value) || 0,
                selling_price: parseFloat(productItem.querySelector('[data-field="selling_price"]').value) || 0,
                order_checked: productItem.querySelector('[data-field="order_checked"]').checked ? 1 : 0
            };
            
            const result = await apiRequest(`/api/meals/${mealId}`, {
                method: 'PUT',
                body: JSON.stringify(data)
            });
            
            if (result) {
                savedCount++;
                productItem.classList.remove('changed');
                productItem.style.borderLeftColor = '#4facfe';
            }
        }
        
        if (savedCount > 0) {
            showModalAlert('success', `${savedCount}개 항목이 성공적으로 저장되었습니다.`);
            changedItems.clear();
            
            // 대시보드 통계 업데이트
            loadStats();
            
            // 변경 히스토리 업데이트
            loadChangeHistory();
            
            // 달력 새로고침
            loadCalendar();
        }
        
    } catch (error) {
        console.error('저장 오류:', error);
        showModalAlert('error', '저장 중 오류가 발생했습니다.');
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = '변경사항 저장';
    }
}

// 모달 알림 표시
function showModalAlert(type, message) {
    const modalAlert = document.getElementById('modalAlert');
    modalAlert.className = `alert ${type}`;
    modalAlert.innerHTML = message;
    modalAlert.style.display = 'block';
    
    setTimeout(() => {
        modalAlert.style.display = 'none';
    }, 5000);
}

// 새 제품 추가 폼 표시
function showAddProductForm() {
    // 학교 목록 업데이트
    updateAddProductSchoolSelect();
    document.getElementById('addProductModal').style.display = 'block';
}

// 제품 추가용 학교 선택 옵션 업데이트
function updateAddProductSchoolSelect() {
    const addProductSchool = document.getElementById('addProductSchool');
    if (addProductSchool) {
        addProductSchool.innerHTML = '<option value="">학교를 선택하세요</option>';
        schools.forEach(school => {
            const option = document.createElement('option');
            option.value = school.id;
            option.textContent = school.name;
            addProductSchool.appendChild(option);
        });
    }
}

// 모달 닫기
function closeDetailModal() {
    document.getElementById('detailModal').style.display = 'none';
    changedItems.clear();
    
    // 선택된 날짜 스타일 제거
    document.querySelectorAll('.calendar-day.selected').forEach(day => {
        day.classList.remove('selected');
    });
}

function closeAddProductModal() {
    document.getElementById('addProductModal').style.display = 'none';
    document.getElementById('addProductForm').reset();
    document.getElementById('addProductAlert').style.display = 'none';
}

// 학교 추가 폼 제출
document.addEventListener('DOMContentLoaded', () => {
    // 학교 추가 폼 이벤트 리스너
    document.getElementById('addSchoolForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const name = document.getElementById('newSchoolName').value.trim();
        const code = document.getElementById('newSchoolCode').value.trim();
        const adminOfficePhone = document.getElementById('newAdminOfficePhone').value.trim();
        const adminOfficeEmail = document.getElementById('newAdminOfficeEmail').value.trim();
        const managerName = document.getElementById('newManagerName').value.trim();
        const managerPhone = document.getElementById('newManagerPhone').value.trim();
        const managerEmail = document.getElementById('newManagerEmail').value.trim();
        
        if (!name) {
            showAddSchoolAlert('error', '학교명을 입력해주세요.');
            return;
        }
        
        try {
            const data = {
                name,
                code: code || null,
                admin_office_phone: adminOfficePhone || null,
                admin_office_email: adminOfficeEmail || null,
                manager_name: managerName || null,
                manager_phone: managerPhone || null,
                manager_email: managerEmail || null
            };
            
            // 토큰 확인
            if (!token) {
                showAddSchoolAlert('error', '로그인이 필요합니다. 페이지를 새로고침하고 다시 로그인해주세요.');
                setTimeout(() => {
                    logout();
                }, 3000);
                return;
            }

            const result = await apiRequest('/api/schools', {
                method: 'POST',
                body: JSON.stringify(data)
            });
            
            // apiRequest가 null을 반환한 경우 (토큰 문제)
            if (result === null) {
                showAddSchoolAlert('error', '인증 오류가 발생했습니다. 다시 로그인해주세요.');
                return;
            }
            
            if (result && result.id) {
                showAddSchoolAlert('success', '학교가 성공적으로 추가되었습니다.');
                
                // 학교 목록 새로고침
                await loadSchools();
                loadSchoolList();
                
                // 폼 리셋
                document.getElementById('addSchoolForm').reset();
                
                // 2초 후 모달 닫기
                setTimeout(() => {
                    closeAddSchoolModal();
                }, 2000);
                
            } else {
                const errorMsg = result?.error || '학교 추가에 실패했습니다.';
                const details = result?.details ? `\n상세: ${result.details}` : '';
                showAddSchoolAlert('error', errorMsg + details);
            }
            
        } catch (error) {
            console.error('학교 추가 오류:', error);
            if (error.message.includes('Failed to fetch')) {
                showAddSchoolAlert('error', '서버 연결에 실패했습니다. 서버가 실행 중인지 확인해주세요.');
            } else {
                showAddSchoolAlert('error', '학교 추가 중 오류가 발생했습니다: ' + error.message);
            }
        }
    });
});

// 새 제품 추가 폼 제출
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('addProductForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const foodItem = document.getElementById('newFoodItem').value.trim();
        const mealType = document.getElementById('newMealType').value.trim();
        const productName = document.getElementById('newProductName').value.trim();
        const unitInfo = document.getElementById('newUnitInfo').value.trim();
        const quantity = parseInt(document.getElementById('newQuantity').value) || 0;
        const unitPrice = parseFloat(document.getElementById('newUnitPrice').value) || 0;
        const sellingPrice = parseFloat(document.getElementById('newSellingPrice').value) || 0;
        const attributeInfo = document.getElementById('newAttributeInfo').value.trim();
        
        if (!foodItem) {
            showAddProductAlert('error', '식품명을 입력해주세요.');
            return;
        }
        
        if (!mealType) {
            showAddProductAlert('error', '식사구분을 선택해주세요.');
            return;
        }
        
        const schoolId = document.getElementById('schoolFilter')?.value || '';
        const addProductSchoolId = document.getElementById('addProductSchool')?.value || '';
        const selectedSchoolId = addProductSchoolId || schoolId;
        
        if (!selectedSchoolId) {
            showAddProductAlert('error', '학교를 선택해주세요.');
            return;
        }
        
        try {
            const data = {
                school_id: parseInt(selectedSchoolId),
                inspection_date: currentModalDate,
                meal_date: currentModalDate,
                meal_type: mealType,
                food_item: foodItem,
                product_name: productName,
                unit_info: unitInfo,
                attribute_info: attributeInfo,
                quantity: quantity,
                unit_price: unitPrice,
                selling_price: sellingPrice,
                order_checked: 0
            };
            
            const result = await apiRequest('/api/meals', {
                method: 'POST',
                body: JSON.stringify(data)
            });
            
            if (result && result.id) {
                showAddProductAlert('success', '새 제품이 성공적으로 추가되었습니다.');
                
                // 현재 모달의 데이터 새로고침
                const refreshSchoolId = document.getElementById('schoolFilter')?.value || '';
                const meals = await apiRequest(`/api/meals?schoolId=${refreshSchoolId}&year=${currentYear}&month=${currentMonth}`) || [];
                currentModalMeals = meals.filter(meal => meal.inspection_date === currentModalDate);
                renderProductList();
                
                // 폼 리셋
                document.getElementById('addProductForm').reset();
                
                // 3초 후 모달 닫기
                setTimeout(() => {
                    closeAddProductModal();
                }, 2000);
                
                // 달력 새로고침
                loadCalendar();
                
            } else {
                showAddProductAlert('error', result?.error || '제품 추가에 실패했습니다.');
            }
            
        } catch (error) {
            console.error('제품 추가 오류:', error);
            showAddProductAlert('error', '제품 추가 중 오류가 발생했습니다.');
        }
    });
});

function showAddProductAlert(type, message) {
    const alert = document.getElementById('addProductAlert');
    alert.className = `alert ${type}`;
    alert.innerHTML = message;
    alert.style.display = 'block';
    
    setTimeout(() => {
        alert.style.display = 'none';
    }, 5000);
}

// 변경 히스토리 로드
async function loadChangeHistory() {
    const changeHistoryContent = document.getElementById('changeHistoryContent');
    
    try {
        const history = await apiRequest('/api/change-history?limit=15') || [];
        
        if (history.length === 0) {
            changeHistoryContent.innerHTML = '<p style="text-align: center; color: #718096; padding: 2rem;">변경 히스토리가 없습니다.</p>';
            return;
        }
        
        // 날짜별로 그룹핑
        const groupedHistory = {};
        history.forEach(item => {
            const changeDate = new Date(item.changed_at).toLocaleDateString('ko-KR');
            if (!groupedHistory[changeDate]) {
                groupedHistory[changeDate] = {};
            }
            
            const key = `${item.meal_data_id}-${item.food_item}`;
            if (!groupedHistory[changeDate][key]) {
                groupedHistory[changeDate][key] = {
                    food_item: item.food_item,
                    meal_type: item.meal_type,
                    inspection_date: item.inspection_date,
                    school_name: item.school_name,
                    changed_by_name: item.changed_by_name,
                    changed_at: item.changed_at,
                    changes: []
                };
            }
            
            groupedHistory[changeDate][key].changes.push({
                field_name: item.field_name,
                old_value: item.old_value,
                new_value: item.new_value
            });
        });
        
        let html = '';
        Object.keys(groupedHistory).forEach(date => {
            Object.keys(groupedHistory[date]).forEach(key => {
                const item = groupedHistory[date][key];
                const changeTime = new Date(item.changed_at).toLocaleTimeString('ko-KR', { 
                    hour: '2-digit', 
                    minute: '2-digit' 
                });
                
                html += `
                    <div class="history-item">
                        <div class="history-header">
                            <div class="history-title">
                                ${item.food_item} (${item.meal_type})
                            </div>
                            <div class="history-time">${date} ${changeTime}</div>
                        </div>
                        <div style="font-size: 0.8rem; color: #718096; margin-bottom: 0.5rem;">
                            📍 ${item.school_name} | 📅 ${item.inspection_date} | 👤 ${item.changed_by_name}
                        </div>
                        <div class="history-details">
                `;
                
                item.changes.forEach(change => {
                    let fieldDisplayName = getFieldDisplayName(change.field_name);
                    let oldValue = formatFieldValue(change.field_name, change.old_value);
                    let newValue = formatFieldValue(change.field_name, change.new_value);
                    
                    html += `
                        <div class="history-change">
                            <span class="history-field">${fieldDisplayName}</span>
                            <div class="history-values">
                                <span class="history-old">${oldValue}</span>
                                <span>→</span>
                                <span class="history-new">${newValue}</span>
                            </div>
                        </div>
                    `;
                });
                
                html += `
                        </div>
                    </div>
                `;
            });
        });
        
        changeHistoryContent.innerHTML = html;
        
    } catch (error) {
        console.error('변경 히스토리 로드 오류:', error);
        changeHistoryContent.innerHTML = '<p style="text-align: center; color: #e53e3e; padding: 2rem;">히스토리 로드 중 오류가 발생했습니다.</p>';
    }
}

// 필드명 표시용 변환
function getFieldDisplayName(fieldName) {
    const fieldMap = {
        'quantity': '수량',
        'product_name': '제품실명',
        'unit_price': '원가',
        'selling_price': '판매가',
        'total_amount': '합계',
        'order_checked': '발주체크'
    };
    return fieldMap[fieldName] || fieldName;
}

// 필드값 형식화
function formatFieldValue(fieldName, value) {
    if (value === null || value === undefined || value === '') {
        return '없음';
    }
    
    switch (fieldName) {
        case 'unit_price':
        case 'selling_price':
        case 'total_amount':
            return `${parseFloat(value).toLocaleString()}원`;
        case 'quantity':
            return `${value}개`;
        case 'order_checked':
            return value === '1' ? '체크됨' : '체크 해제';
        default:
            return value;
    }
}

// 상세 정보 카드 닫기
function closeDayDetails() {
    const dayDetailsCard = document.getElementById('dayDetailsCard');
    dayDetailsCard.style.display = 'none';
    
    // 선택된 날짜 스타일 제거
    document.querySelectorAll('.calendar-day.selected').forEach(day => {
        day.classList.remove('selected');
    });
}

// 청구서 옵션 로드
function loadBillingOptions() {
    // 학교 목록 로드
    const billingSchool = document.getElementById('billingSchool');
    if (billingSchool) {
        billingSchool.innerHTML = '<option value="">학교를 선택하세요</option>';
        schools.forEach(school => {
            const option = document.createElement('option');
            option.value = school.id;
            option.textContent = school.name;
            billingSchool.appendChild(option);
        });
    }
    
    // 년도 옵션 로드 (현재년도 기준 -2년 ~ +1년)
    const billingYear = document.getElementById('billingYear');
    if (billingYear) {
        billingYear.innerHTML = '';
        const currentYear = new Date().getFullYear();
        for (let year = currentYear - 2; year <= currentYear + 1; year++) {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = year + '년';
            if (year === currentYear) option.selected = true;
            billingYear.appendChild(option);
        }
    }
    
    // 월 기본값 설정
    const billingMonth = document.getElementById('billingMonth');
    if (billingMonth) {
        const currentMonth = new Date().getMonth() + 1;
        billingMonth.value = currentMonth;
    }
}

// 청구서 생성
async function generateBill() {
    const schoolId = document.getElementById('billingSchool').value;
    const year = document.getElementById('billingYear').value;
    const month = document.getElementById('billingMonth').value;
    
    if (!schoolId) {
        alert('학교를 선택해주세요.');
        return;
    }
    
    if (!year || !month) {
        alert('년도와 월을 선택해주세요.');
        return;
    }
    
    const billContent = document.getElementById('billContent');
    billContent.innerHTML = '<div class="loading">청구서를 생성하는 중...</div>';
    
    try {
        // 해당 학교의 해당 월 데이터 조회
        const meals = await apiRequest(`/api/meals?schoolId=${schoolId}&year=${year}&month=${month}`) || [];
        
        // 발주된 항목만 필터링 (order_checked = 1)
        const orderedMeals = meals.filter(meal => meal.order_checked === 1);
        
        if (orderedMeals.length === 0) {
            billContent.innerHTML = '<p style="text-align: center; color: #718096; padding: 3rem;">해당 기간에 발주된 제품이 없습니다.</p>';
            return;
        }
        
        // 학교 정보 찾기
        const school = schools.find(s => s.id == schoolId);
        const schoolName = school ? school.name : '알 수 없는 학교';
        
        // 제품별로 그룹핑하여 합계 계산
        const productSummary = {};
        orderedMeals.forEach(meal => {
            const key = meal.product_name || meal.food_item;
            if (!productSummary[key]) {
                productSummary[key] = {
                    product_name: meal.product_name || meal.food_item,
                    food_item: meal.food_item,
                    unit_info: meal.unit_info,
                    total_quantity: 0,
                    unit_price: parseFloat(meal.unit_price || 0),
                    selling_price: parseFloat(meal.selling_price || 0),
                    total_amount: 0
                };
            }
            productSummary[key].total_quantity += parseInt(meal.quantity || 0);
            productSummary[key].total_amount += parseFloat(meal.total_amount || 0);
        });
        
        // 청구서 HTML 생성
        let billHtml = `
            <div class="bill-header">
                <div class="bill-title">급식 제품 공급 청구서</div>
                <div style="color: #718096; font-size: 1.1rem;">${year}년 ${month}월</div>
            </div>
            
            <div class="bill-info">
                <div class="bill-info-item">
                    <h4>공급처 정보</h4>
                    <p><strong>학교명:</strong> ${schoolName}</p>
                    <p><strong>기간:</strong> ${year}년 ${month}월</p>
                    <p><strong>생성일:</strong> ${new Date().toLocaleDateString('ko-KR')}</p>
                </div>
                <div class="bill-info-item">
                    <h4>청구서 요약</h4>
                    <p><strong>총 제품 종류:</strong> ${Object.keys(productSummary).length}개</p>
                    <p><strong>총 공급량:</strong> ${Object.values(productSummary).reduce((sum, item) => sum + item.total_quantity, 0)}개</p>
                    <p><strong>총 금액:</strong> ${Object.values(productSummary).reduce((sum, item) => sum + item.total_amount, 0).toLocaleString()}원</p>
                </div>
            </div>
            
            <table class="bill-table">
                <thead>
                    <tr>
                        <th>제품명</th>
                        <th>식품명</th>
                        <th>단위</th>
                        <th>수량</th>
                        <th>단가</th>
                        <th>판매가</th>
                        <th>합계</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        let totalAmount = 0;
        Object.values(productSummary).forEach(item => {
            totalAmount += item.total_amount;
            billHtml += `
                <tr>
                    <td><strong>${item.product_name}</strong></td>
                    <td>${item.food_item}</td>
                    <td>${item.unit_info || '-'}</td>
                    <td>${item.total_quantity.toLocaleString()}개</td>
                    <td>${item.unit_price.toLocaleString()}원</td>
                    <td>${item.selling_price.toLocaleString()}원</td>
                    <td>${item.total_amount.toLocaleString()}원</td>
                </tr>
            `;
        });
        
        billHtml += `
                    <tr class="bill-total">
                        <td colspan="6" style="text-align: right;"><strong>총 합계</strong></td>
                        <td><strong>${totalAmount.toLocaleString()}원</strong></td>
                    </tr>
                </tbody>
            </table>
            
            <div class="export-buttons">
                <button class="export-btn" onclick="exportToPDF()">PDF 내보내기</button>
                <button class="export-btn" onclick="exportToExcel()">Excel 내보내기</button>
                <button class="export-btn" onclick="printBill()">인쇄하기</button>
            </div>
        `;
        
        billContent.innerHTML = billHtml;
        
    } catch (error) {
        console.error('청구서 생성 오류:', error);
        billContent.innerHTML = '<p style="text-align: center; color: #e53e3e; padding: 3rem;">청구서 생성 중 오류가 발생했습니다.</p>';
    }
}

// 달력에서 청구서 버튼 클릭
function showBillReport() {
    const schoolId = document.getElementById('schoolFilter')?.value || '';
    
    if (!schoolId) {
        alert('학교를 선택한 후 청구서를 확인하세요.');
        return;
    }
    
    // 청구서 탭으로 이동
    showTab('billing');
    
    // 현재 달력의 학교와 년월 정보를 청구서 폼에 설정
    const billingSchool = document.getElementById('billingSchool');
    const billingYear = document.getElementById('billingYear');
    const billingMonth = document.getElementById('billingMonth');
    
    if (billingSchool) billingSchool.value = schoolId;
    if (billingYear) billingYear.value = currentYear;
    if (billingMonth) billingMonth.value = currentMonth;
    
    // 자동으로 청구서 생성
    setTimeout(() => {
        generateBill();
    }, 100);
}

// PDF 내보내기
function exportToPDF() {
    const billContent = document.getElementById('billContent').innerHTML;
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>급식 제품 공급 청구서</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                .bill-header { text-align: center; padding: 2rem 0; border-bottom: 2px solid #333; margin-bottom: 2rem; }
                .bill-title { font-size: 2rem; font-weight: bold; margin-bottom: 1rem; }
                .bill-info { display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; margin-bottom: 2rem; }
                .bill-info-item { background: #f8f8f8; padding: 1rem; border-radius: 8px; }
                .bill-table { width: 100%; border-collapse: collapse; margin-bottom: 2rem; }
                .bill-table th, .bill-table td { padding: 1rem; text-align: left; border: 1px solid #ccc; }
                .bill-table th { background: #333; color: white; }
                .bill-table tr:nth-child(even) { background: #f8f8f8; }
                .bill-total { background: #333; color: white; font-weight: bold; }
                .export-buttons { display: none; }
                @media print { .export-buttons { display: none !important; } }
            </style>
        </head>
        <body>${billContent}</body>
        </html>
    `);
    printWindow.document.close();
    
    setTimeout(() => {
        printWindow.print();
        printWindow.close();
    }, 250);
}

// Excel 내보내기 (CSV 형식)
function exportToExcel() {
    const schoolId = document.getElementById('billingSchool').value;
    const year = document.getElementById('billingYear').value;
    const month = document.getElementById('billingMonth').value;
    const school = schools.find(s => s.id == schoolId);
    const schoolName = school ? school.name : '알 수 없는 학교';
    
    // 현재 청구서 테이블에서 데이터 추출
    const table = document.querySelector('.bill-table');
    if (!table) {
        alert('먼저 청구서를 생성해주세요.');
        return;
    }
    
    let csvContent = `급식 제품 공급 청구서\n`;
    csvContent += `학교명,${schoolName}\n`;
    csvContent += `기간,${year}년 ${month}월\n`;
    csvContent += `생성일,${new Date().toLocaleDateString('ko-KR')}\n\n`;
    
    // 테이블 헤더
    const headers = Array.from(table.querySelectorAll('th')).map(th => th.textContent);
    csvContent += headers.join(',') + '\n';
    
    // 테이블 데이터 (마지막 총계 행 제외)
    const rows = Array.from(table.querySelectorAll('tbody tr:not(.bill-total)'));
    rows.forEach(row => {
        const cells = Array.from(row.querySelectorAll('td')).map(td => td.textContent.replace(/,/g, ''));
        csvContent += cells.join(',') + '\n';
    });
    
    // 총계 행
    const totalRow = table.querySelector('.bill-total');
    if (totalRow) {
        const totalCells = Array.from(totalRow.querySelectorAll('td')).map(td => td.textContent.replace(/,/g, ''));
        csvContent += totalCells.join(',') + '\n';
    }
    
    // 다운로드 (BOM 추가로 한글 깨짐 방지)
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `청구서_${schoolName}_${year}년${month}월.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// 인쇄하기
function printBill() {
    const billContent = document.getElementById('billContent').innerHTML;
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>급식 제품 공급 청구서</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                .bill-header { text-align: center; padding: 2rem 0; border-bottom: 2px solid #333; margin-bottom: 2rem; }
                .bill-title { font-size: 2rem; font-weight: bold; margin-bottom: 1rem; }
                .bill-info { display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; margin-bottom: 2rem; }
                .bill-info-item { background: #f8f8f8; padding: 1rem; border-radius: 8px; }
                .bill-table { width: 100%; border-collapse: collapse; margin-bottom: 2rem; }
                .bill-table th, .bill-table td { padding: 1rem; text-align: left; border: 1px solid #ccc; }
                .bill-table th { background: #333; color: white; }
                .bill-table tr:nth-child(even) { background: #f8f8f8; }
                .bill-total { background: #333; color: white; font-weight: bold; }
                .export-buttons { display: none; }
                @media print { body { margin: 0; } .export-buttons { display: none !important; } }
            </style>
        </head>
        <body>${billContent}</body>
        </html>
    `);
    printWindow.document.close();
    printWindow.print();
}

// 배달명단 표시 (날짜 선택 달력 열기)
function showDeliveryList() {
    // 날짜 선택 달력 모달 열기
    document.getElementById('datePickerModal').style.display = 'block';
    
    // 현재 날짜로 달력 초기화
    pickerCurrentYear = new Date().getFullYear();
    pickerCurrentMonth = new Date().getMonth() + 1;
    renderDatePickerCalendar();
}

// 배달명단 생성
async function generateDeliveryList(selectedDate) {
    const deliveryContent = document.getElementById('deliveryContent');
    const deliveryAlert = document.getElementById('deliveryAlert');
    const exportButtons = document.getElementById('deliveryExportButtons');
    
    deliveryContent.innerHTML = '<div class="loading">배달명단을 생성하는 중...</div>';
    deliveryAlert.style.display = 'none';
    exportButtons.style.display = 'none';
    
    try {
        // 해당 날짜의 모든 학교 데이터 조회 (schoolId 없이 전체 조회)
        const year = selectedDate.split('-')[0];
        const month = selectedDate.split('-')[1];
        const meals = await apiRequest(`/api/meals?year=${year}&month=${month}`) || [];
        
        // 선택된 날짜의 데이터만 필터링 (검수예정일자 기준)
        const dayMeals = meals.filter(meal => meal.inspection_date === selectedDate);
        
        if (dayMeals.length === 0) {
            deliveryContent.innerHTML = '<p style="text-align: center; color: #718096; padding: 3rem;">해당 날짜에 등록된 제품이 없습니다.</p>';
            return;
        }
        
        // 전체 학교 배달명단이므로 학교명은 "전체 학교"로 표시
        const schoolName = '전체 학교';
        
        // 날짜 포맷팅
        const dateParts = selectedDate.split('-');
        const formattedDate = `${dateParts[0]}년 ${parseInt(dateParts[1])}월 ${parseInt(dateParts[2])}일`;
        
        // 모달 제목 업데이트
        document.getElementById('deliveryModalTitle').textContent = `일일배달명단 - ${formattedDate}`;
        
        // 학교별로 그룹핑
        const schoolGroups = {};
        dayMeals.forEach(meal => {
            const schoolName = meal.school_name || '알 수 없는 학교';
            if (!schoolGroups[schoolName]) {
                schoolGroups[schoolName] = {};
            }
            const mealType = meal.meal_type || '기타';
            if (!schoolGroups[schoolName][mealType]) {
                schoolGroups[schoolName][mealType] = [];
            }
            schoolGroups[schoolName][mealType].push(meal);
        });
        
        // 배달명단 HTML 생성
        let deliveryHtml = `
            <div class="delivery-header">
                <div class="delivery-title">일일배달명단</div>
                <div class="delivery-date">${formattedDate} (${schoolName})</div>
            </div>
            
            <table class="delivery-table">
                <thead>
                    <tr>
                        <th>순번</th>
                        <th>학교명</th>
                        <th>식사구분</th>
                        <th>제품실명</th>
                        <th>용량</th>
                        <th>수량</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        let itemNumber = 1;
        
        // 학교별로 순회 (배달순번 순서 유지)
        // 서버에서 이미 delivery_sequence로 정렬되어 온 순서대로 유지
        const schoolOrder = [];
        const schoolSequences = {};
        dayMeals.forEach(meal => {
            const schoolName = meal.school_name;
            if (!schoolOrder.includes(schoolName)) {
                schoolOrder.push(schoolName);
                schoolSequences[schoolName] = meal.delivery_sequence || 0;
            }
        });
        
        schoolOrder.forEach(schoolName => {
            const mealTypes = schoolGroups[schoolName];
            
            // 각 학교의 식사구분별로 순회
            Object.keys(mealTypes).forEach(mealType => {
                const meals = mealTypes[mealType];
                const mealTypeClass = getMealTypeClass(mealType);
                
                meals.forEach(meal => {
                    const productName = meal.product_name || meal.food_item;
                    const unitInfo = meal.unit_info || '-';
                    const quantity = meal.quantity || 0;
                    const isOrdered = meal.order_checked === 1;
                    
                    deliveryHtml += `
                        <tr style="${isOrdered ? 'background: #f0fff4;' : ''}">
                            <td>${itemNumber}</td>
                            <td><strong>${schoolName}</strong></td>
                            <td><span class="meal-type-tag ${mealTypeClass}">${mealType}</span></td>
                            <td><strong>${productName}</strong></td>
                            <td>${unitInfo}</td>
                            <td>${quantity}개</td>
                        </tr>
                    `;
                    itemNumber++;
                });
            });
        });
        
        deliveryHtml += `
                </tbody>
            </table>
        `;
        
        // 총계 정보
        const totalItems = dayMeals.length;
        const totalQuantity = dayMeals.reduce((sum, meal) => sum + (parseInt(meal.quantity) || 0), 0);
        const orderedItems = dayMeals.filter(meal => meal.order_checked === 1).length;
        
        deliveryHtml += `
            <div style="background: #f8fafc; padding: 1rem; border-radius: 8px; margin-top: 1rem;">
                <h4 style="margin-bottom: 0.5rem; color: #2d3748;">배달 요약</h4>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; font-size: 0.9rem;">
                    <div><strong>총 품목:</strong> ${totalItems}개</div>
                    <div><strong>총 수량:</strong> ${totalQuantity}개</div>
                    <div><strong>발주 품목:</strong> ${orderedItems}개</div>
                </div>
            </div>
        `;
        
        deliveryContent.innerHTML = deliveryHtml;
        exportButtons.style.display = 'block';
        
    } catch (error) {
        console.error('배달명단 생성 오류:', error);
        deliveryContent.innerHTML = '<p style="text-align: center; color: #e53e3e; padding: 3rem;">배달명단 생성 중 오류가 발생했습니다.</p>';
    }
}

// 식사구분별 클래스 반환
function getMealTypeClass(mealType) {
    const type = mealType.toLowerCase();
    if (type.includes('조식') || type.includes('아침')) return 'meal-type-breakfast';
    if (type.includes('중식') || type.includes('점심')) return 'meal-type-lunch';
    if (type.includes('석식') || type.includes('저녁')) return 'meal-type-dinner';
    if (type.includes('간식')) return 'meal-type-snack';
    return 'meal-type-lunch'; // 기본값
}

// 배달명단 모달 닫기
function closeDeliveryModal() {
    document.getElementById('deliveryListModal').style.display = 'none';
}

// 배달명단 인쇄
function printDeliveryList() {
    const deliveryContent = document.getElementById('deliveryContent').innerHTML;
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>일일배달명단</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; font-size: 12px; }
                .delivery-header { text-align: center; padding: 1rem 0; border-bottom: 2px solid #333; margin-bottom: 1rem; }
                .delivery-title { font-size: 1.5rem; font-weight: bold; margin-bottom: 0.5rem; }
                .delivery-date { color: #666; font-size: 1rem; }
                .delivery-table { width: 100%; border-collapse: collapse; margin-bottom: 1rem; }
                .delivery-table th, .delivery-table td { padding: 0.5rem; text-align: left; border: 1px solid #ccc; }
                .delivery-table th { background: #333; color: white; }
                .delivery-table tr:nth-child(even) { background: #f8f8f8; }
                .meal-type-tag { display: inline-block; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.8rem; font-weight: bold; background: #e2e8f0; }
                h4 { margin: 1rem 0 0.5rem 0; }
                @media print { body { margin: 0; font-size: 11px; } }
            </style>
        </head>
        <body>${deliveryContent}</body>
        </html>
    `);
    printWindow.document.close();
    printWindow.print();
}

// 배달명단 Excel 내보내기
function exportDeliveryToExcel() {
    const deliveryTable = document.querySelector('.delivery-table');
    if (!deliveryTable) {
        alert('먼저 배달명단을 생성해주세요.');
        return;
    }
    
    const title = document.querySelector('.delivery-title').textContent;
    const date = document.querySelector('.delivery-date').textContent;
    
    let csvContent = `${title}\n${date}\n\n`;
    
    // 테이블 헤더
    const headers = Array.from(deliveryTable.querySelectorAll('th')).map(th => th.textContent);
    csvContent += headers.join(',') + '\n';
    
    // 테이블 데이터
    const rows = Array.from(deliveryTable.querySelectorAll('tbody tr'));
    rows.forEach(row => {
        const cells = Array.from(row.querySelectorAll('td')).map(td => {
            // 식사구분 태그에서 텍스트만 추출
            const mealTypeTag = td.querySelector('.meal-type-tag');
            if (mealTypeTag) {
                return mealTypeTag.textContent;
            }
            return td.textContent.replace(/,/g, '');
        });
        csvContent += cells.join(',') + '\n';
    });
    
    // 다운로드 (BOM 추가로 한글 깨짐 방지)
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `일일배달명단_${date.replace(/[^0-9]/g, '')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// 날짜 선택 달력 렌더링
function renderDatePickerCalendar() {
    const calendarView = document.getElementById('datePickerCalendar');
    const firstDay = new Date(pickerCurrentYear, pickerCurrentMonth - 1, 1);
    const lastDay = new Date(pickerCurrentYear, pickerCurrentMonth, 0);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - firstDay.getDay());
    
    let html = `
        <div class="calendar-header">일</div>
        <div class="calendar-header">월</div>
        <div class="calendar-header">화</div>
        <div class="calendar-header">수</div>
        <div class="calendar-header">목</div>
        <div class="calendar-header">금</div>
        <div class="calendar-header">토</div>
    `;
    
    // 6주간 표시
    for (let week = 0; week < 6; week++) {
        for (let day = 0; day < 7; day++) {
            const date = new Date(startDate);
            date.setDate(startDate.getDate() + (week * 7) + day);
            
            const isCurrentMonth = date.getMonth() === pickerCurrentMonth - 1;
            const isToday = date.toDateString() === new Date().toDateString();
            
            // 로컬 날짜 문자열 생성
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const dayNum = String(date.getDate()).padStart(2, '0');
            const dateStr = `${year}-${month}-${dayNum}`;
            
            let dayClasses = 'date-picker-day';
            if (isToday) dayClasses += ' today';
            if (!isCurrentMonth) dayClasses += ' other-month';
            
            html += `
                <div class="${dayClasses}" onclick="selectDateForDelivery('${dateStr}')" data-date="${dateStr}">
                    ${date.getDate()}
                </div>
            `;
        }
    }
    
    calendarView.innerHTML = html;
    updatePickerMonthDisplay();
}

// 날짜 선택 달력 월 표시 업데이트
function updatePickerMonthDisplay() {
    const monthNames = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
    const pickerCurrentMonthEl = document.getElementById('pickerCurrentMonth');
    if (pickerCurrentMonthEl) {
        pickerCurrentMonthEl.textContent = `${pickerCurrentYear}년 ${monthNames[pickerCurrentMonth - 1]}`;
    }
}

// 날짜 선택 달력 월 변경
function changePickerMonth(delta) {
    pickerCurrentMonth += delta;
    
    if (pickerCurrentMonth > 12) {
        pickerCurrentYear++;
        pickerCurrentMonth = 1;
    } else if (pickerCurrentMonth < 1) {
        pickerCurrentYear--;
        pickerCurrentMonth = 12;
    }
    
    renderDatePickerCalendar();
}

// 날짜 선택 (배달명단용)
async function selectDateForDelivery(dateStr) {
    // 선택된 날짜 스타일 적용
    document.querySelectorAll('.date-picker-day.selected').forEach(day => {
        day.classList.remove('selected');
    });
    document.querySelector(`[data-date="${dateStr}"]`).classList.add('selected');
    
    // 날짜 선택 모달 닫기
    closeDatePickerModal();
    
    // 배달명단 생성 및 표시
    await generateDeliveryList(dateStr);
    document.getElementById('deliveryListModal').style.display = 'block';
}

// 오늘 날짜 선택 (배달명단용)
async function selectTodayForDelivery() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;
    
    await selectDateForDelivery(todayStr);
}

// 날짜 선택 모달 닫기
function closeDatePickerModal() {
    document.getElementById('datePickerModal').style.display = 'none';
}

// 학교 추가 모달 닫기
function closeAddSchoolModal() {
    document.getElementById('addSchoolModal').style.display = 'none';
    document.getElementById('addSchoolForm').reset();
    document.getElementById('addSchoolAlert').style.display = 'none';
}

// 학교 추가 알림 표시
function showAddSchoolAlert(type, message) {
    const alert = document.getElementById('addSchoolAlert');
    alert.className = `alert ${type}`;
    alert.innerHTML = message;
    alert.style.display = 'block';
    
    setTimeout(() => {
        alert.style.display = 'none';
    }, 5000);
}

// =================== 정산 관리 기능 ===================

// 정산 탭 전환
function showSettlementTab(tabName) {
    // 탭 버튼 활성화
    document.querySelectorAll('#settlement .nav-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    event.target.classList.add('active');
    
    // 탭 내용 표시/숨김
    document.querySelectorAll('.settlement-content').forEach(content => {
        content.style.display = 'none';
    });
    
    if (tabName === 'school') {
        document.getElementById('schoolSettlement').style.display = 'block';
        populateSettlementSelects();
    } else if (tabName === 'total') {
        document.getElementById('totalSettlement').style.display = 'block';
        populateTotalSettlementSelects();
    }
}

// 정산용 셀렉트 박스 채우기
function populateSettlementSelects() {
    // 학교 목록
    const schoolSelect = document.getElementById('settlementSchool');
    schoolSelect.innerHTML = '<option value="">학교를 선택하세요</option>';
    schools.forEach(school => {
        schoolSelect.innerHTML += `<option value="${school.id}">${school.name}</option>`;
    });
    
    // 연도 목록
    const yearSelect = document.getElementById('settlementYear');
    yearSelect.innerHTML = '';
    for (let year = currentYear - 2; year <= currentYear + 1; year++) {
        yearSelect.innerHTML += `<option value="${year}" ${year === currentYear ? 'selected' : ''}>${year}년</option>`;
    }
    
    // 월 선택을 현재 월로 설정
    document.getElementById('settlementMonth').value = currentMonth;
}

// 전체 정산용 셀렉트 박스 채우기
function populateTotalSettlementSelects() {
    const yearSelect = document.getElementById('totalSettlementYear');
    yearSelect.innerHTML = '';
    for (let year = currentYear - 2; year <= currentYear + 1; year++) {
        yearSelect.innerHTML += `<option value="${year}" ${year === currentYear ? 'selected' : ''}>${year}년</option>`;
    }
    
    document.getElementById('totalSettlementMonth').value = currentMonth;
}

// 정산 데이터 생성
async function generateSettlement() {
    const schoolId = document.getElementById('settlementSchool').value;
    const year = document.getElementById('settlementYear').value;
    const month = document.getElementById('settlementMonth').value;
    
    if (!schoolId || !year || !month) {
        showMessage('학교, 연도, 월을 모두 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    try {
        const response = await fetch('/api/settlement/generate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                schoolId: schoolId,
                settlementMonth: settlementMonth
            })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showMessage(result.message, 'success');
            // 생성 후 바로 조회
            loadSettlementData();
        } else {
            showMessage(result.error || '정산 생성에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('정산 생성 오류:', error);
        showMessage('정산 생성 중 오류가 발생했습니다', 'error');
    }
}

// 정산 데이터 조회
async function loadSettlementData() {
    const schoolId = document.getElementById('settlementSchool').value;
    const year = document.getElementById('settlementYear').value;
    const month = document.getElementById('settlementMonth').value;
    
    if (!schoolId || !year || !month) {
        showMessage('학교, 연도, 월을 모두 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    try {
        const response = await fetch(`/api/settlement/school/${schoolId}/${settlementMonth}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        const result = await response.json();
        
        if (response.ok) {
            displaySettlementData(result);
        } else {
            document.getElementById('settlementTable').innerHTML = 
                `<p style="text-align: center; color: #e53e3e; padding: 3rem;">${result.error}</p>`;
        }
    } catch (error) {
        console.error('정산 데이터 조회 오류:', error);
        document.getElementById('settlementTable').innerHTML = 
            '<p style="text-align: center; color: #e53e3e; padding: 3rem;">데이터 조회 중 오류가 발생했습니다</p>';
    }
}

// 정산 데이터 표시
function displaySettlementData(result) {
    const { data, summary } = result;
    
    if (!data || data.length === 0) {
        document.getElementById('settlementTable').innerHTML = 
            '<p style="text-align: center; color: #718096; padding: 3rem;">정산 데이터가 없습니다. 정산 생성 버튼을 클릭하세요.</p>';
        return;
    }
    
    let tableHtml = `
        <div class="settlement-table">
            <table>
                <thead>
                    <tr>
                        <th>날짜</th>
                        <th>제품명</th>
                        <th>제품실명</th>
                        <th>수량</th>
                        <th>원가</th>
                        <th>판매가</th>
                        <th>합계</th>
                        <th>마진</th>
                        <th>발주</th>
                        <th>액션</th>
                    </tr>
                </thead>
                <tbody>
    `;
    
    data.forEach(item => {
        // 날짜 표시를 위한 데이터 처리
        const inspectionDate = item.inspection_date ? 
            new Date(item.inspection_date).toLocaleDateString('ko-KR', { 
                month: '2-digit', 
                day: '2-digit' 
            }) : '';
        
        tableHtml += `
            <tr data-id="${item.id}" data-total-amount="${item.total_amount}" data-margin="${item.margin}" data-meal-data-id="${item.meal_data_id || ''}">
                <td>${inspectionDate}</td>
                <td>${item.product_name || item.food_item}</td>
                <td><input type="text" class="settlement-input" value="${item.food_item || ''}" onchange="updateSettlementItem(${item.id}, 'food_item', this.value)" placeholder="제품실명 입력" style="width: 120px;"></td>
                <td><input type="number" class="settlement-input" value="${item.quantity}" onchange="updateSettlementItem(${item.id}, 'quantity', this.value)" min="0" step="0.1"></td>
                <td><input type="number" class="settlement-input" value="${item.cost_price}" onchange="updateSettlementItem(${item.id}, 'cost_price', this.value)" step="0.01"></td>
                <td><input type="number" class="settlement-input" value="${item.selling_price}" onchange="updateSettlementItem(${item.id}, 'selling_price', this.value)" step="0.01"></td>
                <td class="total-amount">${formatNumber(item.total_amount)}원</td>
                <td class="margin">${formatNumber(item.margin)}원</td>
                <td><input type="checkbox" ${item.order_checked ? 'checked' : ''} onchange="updateSettlementItem(${item.id}, 'order_checked', this.checked ? 1 : 0)" style="transform: scale(1.2);"></td>
                <td><button class="btn btn-secondary" onclick="saveSettlementItem(${item.id})">저장</button></td>
            </tr>
        `;
    });
    
    tableHtml += `
                </tbody>
            </table>
        </div>
        
        <div class="settlement-summary">
            <div class="summary-item">
                <div class="summary-label">총 판매액</div>
                <div class="summary-value" id="totalAmountSummary">${formatNumber(summary.totalAmount)}원</div>
            </div>
            <div class="summary-item">
                <div class="summary-label">총 마진</div>
                <div class="summary-value" id="totalMarginSummary">${formatNumber(summary.totalMargin)}원</div>
            </div>
            <div class="summary-item">
                <div class="summary-label">잔액</div>
                <div class="summary-value" id="totalBalanceSummary">${formatNumber(summary.totalBalance)}원</div>
            </div>
            <div class="summary-item" style="grid-column: span 4;">
                <button class="btn btn-primary" onclick="saveSettlementChanges()" style="width: 200px; margin-top: 1rem;">저장</button>
            </div>
        </div>
    `;
    
    document.getElementById('settlementTable').innerHTML = tableHtml;
}

// 총계 정보 저장 - 입금액 초기화 문제 해결
async function saveSummaryData() {
    const schoolId = document.getElementById('settlementSchool').value;
    const year = document.getElementById('settlementYear').value;
    const month = document.getElementById('settlementMonth').value;
    const depositDate = document.getElementById('summaryDepositDate').value;
    const depositAmount = parseFloat(document.getElementById('summaryDepositAmount').value) || 0;
    
    if (!schoolId || !year || !month) {
        showMessage('학교, 연도, 월을 모두 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    console.log(`💰 총계 정보 저장 시작:`, {
        schoolId, settlementMonth, depositDate, depositAmount
    });
    
    try {
        const result = await apiRequest('/api/settlement/summary', {
            method: 'PUT',
            body: JSON.stringify({
                schoolId,
                settlementMonth,
                depositDate,
                depositAmount
            })
        });
        
        if (result) {
            showMessage('총계 정보가 저장되었습니다', 'success');
            
            // 입금액 초기화 방지: 화면의 입금액 값 유지
            const currentDepositAmount = document.getElementById('summaryDepositAmount').value;
            const currentDepositDate = document.getElementById('summaryDepositDate').value;
            
            // 데이터 새로고침 (서버 응답 데이터로 총계 업데이트)
            if (result.data) {
                document.getElementById('totalAmountSummary').textContent = formatNumber(result.data.totalSales) + '원';
                document.getElementById('totalMarginSummary').textContent = formatNumber(result.data.totalMargin) + '원';
                document.getElementById('totalBalanceSummary').textContent = formatNumber(result.data.totalBalance) + '원';
                
                // 입금 정보는 사용자가 입력한 값으로 유지
                document.getElementById('summaryDepositAmount').value = currentDepositAmount;
                document.getElementById('summaryDepositDate').value = currentDepositDate;
            }
        }
    } catch (error) {
        console.error('총계 정보 저장 오류:', error);
        showMessage('총계 정보 저장에 실패했습니다', 'error');
    }
}

// 학교별정산 변경사항 저장 (입금 정보 제외)
async function saveSettlementChanges() {
    const schoolId = document.getElementById('settlementSchool').value;
    const year = document.getElementById('settlementYear').value;
    const month = document.getElementById('settlementMonth').value;
    
    if (!schoolId || !year || !month) {
        showMessage('학교, 연도, 월을 모두 선택해주세요', 'error');
        return;
    }
    
    console.log(`💾 학교별정산 변경사항 저장 시작`);
    
    try {
        // 현재 화면에서 수정된 모든 항목들을 저장
        const rows = document.querySelectorAll('#settlementTable tr[data-id]');
        let savedCount = 0;
        let errors = [];
        
        for (const row of rows) {
            const id = row.getAttribute('data-id');
            try {
                await saveSettlementItem(id);
                savedCount++;
            } catch (error) {
                errors.push(`ID ${id}: ${error.message}`);
            }
        }
        
        if (errors.length === 0) {
            showMessage(`✅ 정산 데이터가 모두 저장되었습니다 (${savedCount}개)`, 'success');
        } else {
            showMessage(`⚠️ 일부 항목 저장 실패: ${errors.length}개`, 'warning');
            console.error('저장 실패 항목들:', errors);
        }
        
        // 달력 새로고침하여 변경사항 반영
        loadCalendar();
        
    } catch (error) {
        console.error('정산 변경사항 저장 오류:', error);
        showMessage('저장 중 오류가 발생했습니다', 'error');
    }
}

// 정산 항목 업데이트
function updateSettlementItem(id, field, value) {
    const row = document.querySelector(`tr[data-id="${id}"]`);
    if (row) {
        row.setAttribute(`data-${field}`, value);
        
        // 자동 계산 (수량, 원가, 판매가 변경 시)
        if (field === 'quantity' || field === 'cost_price' || field === 'selling_price') {
            // 새로운 테이블 구조에 맞게 값 가져오기 (날짜, 제품명, 제품실명 추가로 인덱스 변경)
            const quantity = parseFloat(row.querySelector('td:nth-child(4) input').value) || 0;
            const costPrice = parseFloat(row.querySelector('td:nth-child(5) input').value) || 0;
            const sellingPrice = parseFloat(row.querySelector('td:nth-child(6) input').value) || 0;
            
            const totalAmount = quantity * sellingPrice;
            const margin = quantity * (sellingPrice - costPrice);
            
            // 결과 업데이트
            row.querySelector('.total-amount').textContent = formatNumber(totalAmount) + '원';
            row.querySelector('.margin').textContent = formatNumber(margin) + '원';
            
            // 데이터 속성도 업데이트
            row.setAttribute('data-total-amount', totalAmount);
            row.setAttribute('data-margin', margin);
            
            // 총계 업데이트
            updateSummaryTotals();
        }
    }
}

// 총계 업데이트 함수
function updateSummaryTotals() {
    const rows = document.querySelectorAll('#settlementTable tr[data-id]');
    let totalAmount = 0;
    let totalMargin = 0;
    
    rows.forEach(row => {
        const amount = parseFloat(row.getAttribute('data-total-amount')) || 0;
        const margin = parseFloat(row.getAttribute('data-margin')) || 0;
        totalAmount += amount;
        totalMargin += margin;
    });
    
    // 총계 표시 업데이트
    const totalAmountElement = document.getElementById('totalAmountSummary');
    const totalMarginElement = document.getElementById('totalMarginSummary');
    const totalBalanceElement = document.getElementById('totalBalanceSummary');
    
    if (totalAmountElement) {
        totalAmountElement.textContent = formatNumber(totalAmount) + '원';
    }
    
    if (totalMarginElement) {
        totalMarginElement.textContent = formatNumber(totalMargin) + '원';
    }
    
    // 잔액은 총 판매액과 동일 (입금액 관리를 전체정산으로 이동)
    if (totalBalanceElement) {
        totalBalanceElement.textContent = formatNumber(totalAmount) + '원';
    }
}

// 정산 항목 저장
async function saveSettlementItem(id) {
    const row = document.querySelector(`tr[data-id="${id}"]`);
    if (!row) return;
    
    // 새로운 테이블 구조에 맞게 값 가져오기 (날짜, 제품명, 제품실명 추가로 인덱스 변경)
    const productName = row.querySelector('td:nth-child(2)').textContent || '';
    const foodItem = row.querySelector('td:nth-child(3) input').value || '';
    const quantity = parseFloat(row.querySelector('td:nth-child(4) input').value) || 0;
    const costPrice = parseFloat(row.querySelector('td:nth-child(5) input').value) || 0;
    const sellingPrice = parseFloat(row.querySelector('td:nth-child(6) input').value) || 0;
    const orderChecked = row.querySelector('td:nth-child(9) input').checked ? 1 : 0;
    
    console.log(`💾 정산 항목 저장: ID ${id}`, {
        productName, foodItem, quantity, costPrice, sellingPrice, orderChecked
    });
    
    try {
        const result = await apiRequest(`/api/settlement/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
                product_name: productName,
                food_item: foodItem,
                quantity: quantity,
                cost_price: costPrice,
                selling_price: sellingPrice,
                order_checked: orderChecked
            })
        });
        
        if (result) {
            showMessage('정산 데이터가 저장되었습니다', 'success');
            
            // 서버에서 받은 계산 결과로 업데이트
            if (result.data) {
                row.querySelector('.total-amount').textContent = formatNumber(result.data.totalAmount) + '원';
                row.querySelector('.margin').textContent = formatNumber(result.data.margin) + '원';
                row.setAttribute('data-total-amount', result.data.totalAmount);
                row.setAttribute('data-margin', result.data.margin);
                
                // 총계 업데이트
                updateSummaryTotals();
            }
            
            // 달력 새로고침하여 변경사항 반영
            loadCalendar();
        }
    } catch (error) {
        console.error('정산 저장 오류:', error);
        showMessage('저장 중 오류가 발생했습니다', 'error');
    }
}

// 전체 정산 데이터 조회
async function loadTotalSettlement() {
    const year = document.getElementById('totalSettlementYear').value;
    const month = document.getElementById('totalSettlementMonth').value;
    
    if (!year || !month) {
        showMessage('연도와 월을 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    try {
        const response = await fetch(`/api/settlement/total/${settlementMonth}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        const result = await response.json();
        
        if (response.ok) {
            displayTotalSettlementData(result);
        } else {
            document.getElementById('totalSettlementTable').innerHTML = 
                `<p style="text-align: center; color: #e53e3e; padding: 3rem;">${result.error}</p>`;
        }
    } catch (error) {
        console.error('전체 정산 데이터 조회 오류:', error);
        document.getElementById('totalSettlementTable').innerHTML = 
            '<p style="text-align: center; color: #e53e3e; padding: 3rem;">데이터 조회 중 오류가 발생했습니다</p>';
    }
}

// 전체 정산 데이터 표시
function displayTotalSettlementData(result) {
    const { data, summary } = result;
    
    console.log('🔍 전체정산 데이터 표시:', {
        dataCount: data?.length || 0,
        data: data?.map(item => ({
            school: item.school_name,
            deposit: item.total_deposit,
            deposit_date: item.deposit_date
        }))
    });
    
    if (!data || data.length === 0) {
        document.getElementById('totalSettlementTable').innerHTML = 
            '<p style="text-align: center; color: #718096; padding: 3rem;">정산 데이터가 없습니다.</p>';
        return;
    }
    
    let tableHtml = `
        <div class="settlement-table">
            <table>
                <thead>
                    <tr>
                        <th>학교명</th>
                        <th>총판매액</th>
                        <th>총마진</th>
                        <th>입금일</th>
                        <th>입금액</th>
                        <th>잔액</th>
                        <th>액션</th>
                    </tr>
                </thead>
                <tbody>
    `;
    
    data.forEach(item => {
        const depositDate = item.deposit_date || '';
        const depositAmount = item.total_deposit || 0;
        const balance = item.balance || (item.total_sales - depositAmount);
        
        tableHtml += `
            <tr data-school-id="${item.school_id}" data-total-sales="${item.total_sales}">
                <td>${item.school_name}</td>
                <td>${formatNumber(item.total_sales)}원</td>
                <td>${formatNumber(item.total_margin)}원</td>
                <td>
                    <input type="date" value="${depositDate}" 
                           onchange="updateTotalSettlementDeposit(${item.school_id}, 'date', this.value)"
                           style="width: 140px; padding: 0.25rem; border: 1px solid #e2e8f0; border-radius: 4px;">
                </td>
                <td>
                    <input type="number" value="${depositAmount}" 
                           onchange="updateTotalSettlementDeposit(${item.school_id}, 'amount', this.value)"
                           style="width: 120px; padding: 0.25rem; border: 1px solid #e2e8f0; border-radius: 4px; text-align: right;">원
                </td>
                <td id="balance-${item.school_id}">${formatNumber(balance)}원</td>
                <td>
                    <button class="btn btn-small btn-primary" onclick="saveTotalSettlementDeposit(${item.school_id})">저장</button>
                </td>
            </tr>
        `;
    });
    
    tableHtml += `
                </tbody>
            </table>
        </div>
        
        <div class="settlement-summary">
            <div class="summary-item">
                <div class="summary-label">전체 판매액</div>
                <div class="summary-value">${formatNumber(summary.grandTotalSales)}원</div>
            </div>
            <div class="summary-item">
                <div class="summary-label">전체 마진</div>
                <div class="summary-value">${formatNumber(summary.grandTotalMargin)}원</div>
            </div>
            <div class="summary-item">
                <div class="summary-label">전체 입금액</div>
                <div class="summary-value">${formatNumber(summary.grandTotalDeposit)}원</div>
            </div>
            <div class="summary-item">
                <div class="summary-label">전체 잔액</div>
                <div class="summary-value">${formatNumber(summary.grandBalance)}원</div>
            </div>
        </div>
    `;
    
    document.getElementById('totalSettlementTable').innerHTML = tableHtml;
}

// 전체정산조회에서 입금 정보 업데이트
function updateTotalSettlementDeposit(schoolId, field, value) {
    const row = document.querySelector(`tr[data-school-id="${schoolId}"]`);
    if (!row) return;
    
    // 현재 데이터 가져오기
    const totalSalesText = row.querySelector('td:nth-child(2)').textContent;
    const totalSales = parseFloat(totalSalesText.replace(/[^\d]/g, '')) || 0;
    
    let depositAmount = 0;
    if (field === 'amount') {
        depositAmount = parseFloat(value) || 0;
    } else {
        const amountInput = row.querySelector('input[type="number"]');
        depositAmount = parseFloat(amountInput.value) || 0;
    }
    
    // 잔액 계산 및 업데이트
    const balance = totalSales - depositAmount;
    const balanceElement = document.getElementById(`balance-${schoolId}`);
    if (balanceElement) {
        balanceElement.textContent = formatNumber(balance) + '원';
    }
    
    // 전체 합계 실시간 업데이트
    updateGrandTotals();
    
    console.log(`💰 입금 정보 변경: 학교ID ${schoolId}, ${field}=${value}, 잔액=${balance}`);
}

// 전체정산조회에서 입금 정보 저장
async function saveTotalSettlementDeposit(schoolId) {
    const year = document.getElementById('totalSettlementYear').value;
    const month = document.getElementById('totalSettlementMonth').value;
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    const row = document.querySelector(`tr[data-school-id="${schoolId}"]`);
    if (!row) {
        showMessage('데이터를 찾을 수 없습니다', 'error');
        return;
    }
    
    const depositDate = row.querySelector('input[type="date"]').value;
    const depositAmount = parseFloat(row.querySelector('input[type="number"]').value) || 0;
    
    console.log(`💾 전체정산 입금 정보 저장: 학교ID ${schoolId}`, {
        settlementMonth, depositDate, depositAmount
    });
    
    try {
        const result = await apiRequest('/api/settlement/total-deposit', {
            method: 'PUT',
            body: JSON.stringify({
                schoolId,
                settlementMonth,
                depositDate,
                depositAmount
            })
        });
        
        if (result) {
            showMessage(`✅ ${row.querySelector('td:nth-child(1)').textContent}의 입금 정보가 저장되었습니다`, 'success');
            
            // 입력한 값 유지 (초기화 방지)
            const currentDepositDate = row.querySelector('input[type="date"]').value;
            const currentDepositAmount = row.querySelector('input[type="number"]').value;
            
            // 전체 합계 다시 계산하여 표시
            updateGrandTotals();
            
            console.log(`✅ 입금 정보 저장 완료: ${currentDepositDate}, ${currentDepositAmount}원`);
        } else {
            showMessage('입금 정보 저장에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('입금 정보 저장 오류:', error);
        showMessage('입금 정보 저장 중 오류가 발생했습니다', 'error');
    }
}

// 전체 합계 업데이트
function updateGrandTotals() {
    const rows = document.querySelectorAll('#totalSettlementTable tr[data-school-id]');
    let grandTotalSales = 0;
    let grandTotalMargin = 0;
    let grandTotalDeposit = 0;
    let grandBalance = 0;
    
    rows.forEach(row => {
        const salesText = row.querySelector('td:nth-child(2)').textContent;
        const marginText = row.querySelector('td:nth-child(3)').textContent;
        const depositAmount = parseFloat(row.querySelector('input[type="number"]').value) || 0;
        
        const sales = parseFloat(salesText.replace(/[^\d]/g, '')) || 0;
        const margin = parseFloat(marginText.replace(/[^\d]/g, '')) || 0;
        
        grandTotalSales += sales;
        grandTotalMargin += margin;
        grandTotalDeposit += depositAmount;
    });
    
    grandBalance = grandTotalSales - grandTotalDeposit;
    
    // 전체 합계 섹션 찾아서 업데이트
    const summarySection = document.querySelector('#totalSettlementTable .settlement-summary');
    if (summarySection) {
        const summaryItems = summarySection.querySelectorAll('.summary-item');
        if (summaryItems.length >= 4) {
            summaryItems[0].querySelector('.summary-value').textContent = formatNumber(grandTotalSales) + '원';
            summaryItems[1].querySelector('.summary-value').textContent = formatNumber(grandTotalMargin) + '원';
            summaryItems[2].querySelector('.summary-value').textContent = formatNumber(grandTotalDeposit) + '원';
            summaryItems[3].querySelector('.summary-value').textContent = formatNumber(grandBalance) + '원';
            
            console.log(`📊 전체 합계 업데이트: 판매액 ${formatNumber(grandTotalSales)}, 입금액 ${formatNumber(grandTotalDeposit)}, 잔액 ${formatNumber(grandBalance)}`);
        }
    }
}

// 정산 엑셀 내보내기
async function exportSettlementExcel() {
    const schoolId = document.getElementById('settlementSchool').value;
    const year = document.getElementById('settlementYear').value;
    const month = document.getElementById('settlementMonth').value;
    
    if (!schoolId || !year || !month) {
        showMessage('학교, 연도, 월을 모두 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    try {
        const response = await fetch(`/api/settlement/export/${schoolId}/${settlementMonth}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.ok) {
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `정산데이터_${settlementMonth}.xlsx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
            showMessage('엑셀 파일이 다운로드되었습니다', 'success');
        } else {
            const errorData = await response.json();
            showMessage(errorData.error || '엑셀 내보내기에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('엑셀 내보내기 오류:', error);
        showMessage('엑셀 내보내기 중 오류가 발생했습니다', 'error');
    }
}

// 전체 정산 엑셀 내보내기
async function exportTotalSettlementExcel() {
    const year = document.getElementById('totalSettlementYear').value;
    const month = document.getElementById('totalSettlementMonth').value;
    
    if (!year || !month) {
        showMessage('연도와 월을 선택해주세요', 'error');
        return;
    }
    
    const settlementMonth = `${year}-${month.padStart(2, '0')}`;
    
    try {
        const response = await fetch(`/api/settlement/export-total/${settlementMonth}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.ok) {
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `전체정산_${settlementMonth}.xlsx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
            showMessage('엑셀 파일이 다운로드되었습니다', 'success');
        } else {
            const errorData = await response.json();
            showMessage(errorData.error || '엑셀 내보내기에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('전체 정산 엑셀 내보내기 오류:', error);
        showMessage('엑셀 내보내기 중 오류가 발생했습니다', 'error');
    }
}

// 숫자 포맷팅 함수
function formatNumber(num) {
    return new Intl.NumberFormat('ko-KR').format(num || 0);
}

// 로그아웃
function logout() {
    console.log('🚪 로그아웃 - 로컬스토리지 정리 및 로그인 페이지로 이동');
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    token = null;
    currentUser = null;
    
    // 강제로 로그인 페이지로 이동
    window.location.href = '/login.html';
}

// 미발주 필터링 함수
function filterUnorderedItems() {
    const isChecked = document.getElementById('unorderedFilter').checked;
    console.log('미발주 필터:', isChecked ? '활성화' : '비활성화');
    
    // 현재 달력을 다시 로드하여 필터를 적용
    loadCalendar();
}

// 발주관리 데이터 로드
async function loadOrderManagement() {
    const year = document.getElementById('orderManagementYear').value;
    const month = document.getElementById('orderManagementMonth').value;
    const day = document.getElementById('orderManagementDay').value;
    
    if (!year || !month || !day) {
        showMessage('년, 월, 일을 모두 선택해주세요', 'error');
        return;
    }
    
    const tableContainer = document.getElementById('orderManagementTable');
    tableContainer.innerHTML = '<div class="loading">발주 데이터를 불러오는 중...</div>';
    
    try {
        const url = `/api/orders?year=${year}&month=${month}&day=${day}`;
        const orders = await apiRequest(url) || [];
        
        if (orders.length === 0) {
            tableContainer.innerHTML = '<p style="text-align: center; color: #718096; padding: 3rem;">해당 날짜에 발주 데이터가 없습니다.</p>';
            return;
        }
        
        const selectedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        
        // 테이블 생성
        let tableHtml = `
            <div class="settlement-table">
                <div style="margin-bottom: 1rem; font-weight: 600; color: #2d3748;">
                    📊 ${selectedDate} 발주 집계 (제품실명별)
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>제품실명</th>
                            <th>규격</th>
                            <th>총수량</th>
                            <th>평균원가</th>
                            <th>평균판매가</th>
                            <th>총합계</th>
                            <th>학교수</th>
                            <th>학교명</th>
                        </tr>
                    </thead>
                    <tbody>
        `;
        
        let grandTotal = 0;
        orders.forEach(order => {
            const totalAmount = order.total_amount || 0;
            grandTotal += totalAmount;
            
            tableHtml += `
                <tr>
                    <td>${order.product_name || '-'}</td>
                    <td>${order.unit_info || '-'}</td>
                    <td style="font-weight: 600; color: #2563eb;">${formatNumber(order.total_quantity || 0)}</td>
                    <td>${formatNumber(Math.round((order.avg_unit_price || 0) * 100) / 100)}원</td>
                    <td>${formatNumber(Math.round((order.avg_selling_price || 0) * 100) / 100)}원</td>
                    <td style="font-weight: 600; color: #dc2626;">${formatNumber(Math.round(totalAmount * 100) / 100)}원</td>
                    <td>${order.school_count || 0}개교</td>
                    <td style="font-size: 0.8rem; max-width: 200px; word-break: break-all;">${order.school_names || '-'}</td>
                </tr>
            `;
        });
        
        // 총계 행 추가
        tableHtml += `
                    <tr style="background: #f8fafc; font-weight: 600; border-top: 2px solid #e2e8f0;">
                        <td colspan="5" style="text-align: right;">총 합계</td>
                        <td style="color: #dc2626;">${formatNumber(Math.round(grandTotal * 100) / 100)}원</td>
                        <td colspan="2">-</td>
                    </tr>
                </tbody>
            </table>
            </div>
        `;
        
        tableContainer.innerHTML = tableHtml;
        
    } catch (error) {
        console.error('발주 데이터 로드 오류:', error);
        tableContainer.innerHTML = '<p style="text-align: center; color: #e53e3e; padding: 3rem;">발주 데이터를 불러오는데 실패했습니다.</p>';
    }
}

// 발주 데이터 엑셀 내보내기
async function exportOrderToExcel() {
    const year = document.getElementById('orderManagementYear').value;
    const month = document.getElementById('orderManagementMonth').value;
    const day = document.getElementById('orderManagementDay').value;
    
    if (!year || !month || !day) {
        showMessage('년, 월, 일을 모두 선택해주세요', 'error');
        return;
    }
    
    try {
        const url = `/api/orders/export?year=${year}&month=${month}&day=${day}`;
        
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.ok) {
            const blob = await response.blob();
            const urlBlob = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = urlBlob;
            const fileName = `발주집계_${year}년${month}월${day}일.xlsx`;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(urlBlob);
            document.body.removeChild(a);
            showMessage('엑셀 파일이 다운로드되었습니다', 'success');
        } else {
            const errorData = await response.json();
            showMessage(errorData.error || '엑셀 내보내기에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('발주 엑셀 내보내기 오류:', error);
        showMessage('엑셀 내보내기 중 오류가 발생했습니다', 'error');
    }
}

// 거래명세표 표시
function showTransactionStatement() {
    const modal = document.getElementById('transactionStatementModal');
    const content = document.getElementById('transactionStatementContent');
    
    // 전역 변수에서 현재 선택된 날짜와 학교 정보 가져오기
    let selectedDate = selectedDetailDate;
    let schoolName = selectedDetailSchool;
    
    // 전역 변수가 없을 경우 현재 날짜 사용
    if (!selectedDate) {
        selectedDate = new Date().toISOString().split('T')[0];
        console.log('⚠️ 선택된 날짜가 없어 현재 날짜를 사용합니다:', selectedDate);
    }
    
    if (!schoolName) {
        schoolName = '알 수 없는 학교';
        console.log('⚠️ 선택된 학교가 없어 기본값을 사용합니다:', schoolName);
    }
    
    console.log('🔍 거래명세표 생성 정보:', { selectedDate, schoolName });
    
    // 거래명세표 생성
    generateTransactionStatement(schoolName, selectedDate);
    
    modal.style.display = 'block';
}

// 거래명세표 생성
async function generateTransactionStatement(schoolName, selectedDate) {
    const content = document.getElementById('transactionStatementContent');
    content.innerHTML = '<div class="loading">거래명세표를 생성하는 중...</div>';
    
    try {
        // 해당 날짜와 학교의 데이터 조회
        const year = selectedDate.split('-')[0];
        const month = selectedDate.split('-')[1];
        const day = selectedDate.split('-')[2];
        
        console.log('🔍 거래명세표 데이터 조회:', { schoolName, selectedDate, year, month });
        
        // schoolName을 사용하여 직접 조회
        const meals = await apiRequest(`/api/meals?year=${year}&month=${month}&schoolName=${encodeURIComponent(schoolName)}`) || [];
        console.log('📊 조회된 전체 데이터:', meals.length, '건');
        
        // 해당 날짜 데이터 필터링
        const dayMeals = meals.filter(meal => meal.inspection_date === selectedDate);
        console.log('📊 해당 날짜 데이터:', dayMeals.length, '건');
        
        if (dayMeals.length === 0) {
            // 디버깅을 위해 더 자세한 정보 표시
            const allDates = [...new Set(meals.map(meal => meal.inspection_date))].sort();
            content.innerHTML = `
                <div style="text-align: center; color: #718096; padding: 3rem;">
                    <p>해당 날짜에 거래 데이터가 없습니다.</p>
                    <div style="margin-top: 1rem; font-size: 0.9rem;">
                        <p><strong>조회 조건:</strong></p>
                        <p>학교: ${schoolName}</p>
                        <p>날짜: ${selectedDate}</p>
                        <p>전체 데이터 수: ${meals.length}건</p>
                        ${allDates.length > 0 ? `<p>등록된 날짜: ${allDates.join(', ')}</p>` : ''}
                    </div>
                </div>
            `;
            return;
        }
        
        // 날짜 포맷팅
        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const formattedDate = `${selectedDate.split('-')[0]}년 ${parseInt(selectedDate.split('-')[1])}월 ${parseInt(selectedDate.split('-')[2])}일`;
        
        // 거래명세표 HTML 생성
        let statementHtml = `
            <div class="bill-header">
                <div class="bill-title">거래명세표</div>
                <div style="margin-top: 1rem; font-size: 1rem;">
                    출력일자: ${todayStr}
                </div>
            </div>
            
            <div class="bill-info">
                <div class="bill-info-item">
                    <h4>공급자 정보</h4>
                    <p>사업자번호: 402-17-63529</p>
                    <p>상호명: 급식우유학교특판</p>
                    <p>대표자: 신경철</p>
                    <p>연락처: 063-223-3309, 010-3019-3309</p>
                    <p>팩스: 063-228-3308</p>
                </div>
                <div class="bill-info-item">
                    <h4>공급받는 자</h4>
                    <p>학교명: ${schoolName}</p>
                    <p>거래일자: ${formattedDate}</p>
                </div>
            </div>
            
            <table class="bill-table">
                <thead>
                    <tr>
                        <th>월</th>
                        <th>일</th>
                        <th>품목</th>
                        <th>규격</th>
                        <th>제품실명</th>
                        <th>수량</th>
                        <th>판매가</th>
                        <th>합계</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        let totalAmount = 0;
        
        dayMeals.forEach(meal => {
            const quantity = meal.quantity || 0;
            const sellingPrice = meal.selling_price || 0;
            const subtotal = quantity * sellingPrice;
            totalAmount += subtotal;
            
            statementHtml += `
                <tr>
                    <td>${parseInt(selectedDate.split('-')[1])}월</td>
                    <td>${parseInt(selectedDate.split('-')[2])}일</td>
                    <td>${meal.food_item || '-'}</td>
                    <td>${meal.unit_info || '-'}</td>
                    <td>${meal.product_real_name || meal.food_item || '-'}</td>
                    <td>${formatNumber(quantity)}</td>
                    <td>${formatNumber(sellingPrice)}원</td>
                    <td>${formatNumber(subtotal)}원</td>
                </tr>
            `;
        });
        
        statementHtml += `
                    <tr class="bill-total">
                        <td colspan="7" style="text-align: right; font-weight: bold;">총 합계</td>
                        <td style="font-weight: bold;">${formatNumber(totalAmount)}원</td>
                    </tr>
                </tbody>
            </table>
        `;
        
        content.innerHTML = statementHtml;
        
    } catch (error) {
        console.error('거래명세표 생성 오류:', error);
        content.innerHTML = '<p style="text-align: center; color: #e53e3e; padding: 3rem;">거래명세표를 생성하는데 실패했습니다.</p>';
    }
}

// 거래명세표 모달 닫기
function closeTransactionStatementModal() {
    document.getElementById('transactionStatementModal').style.display = 'none';
}

// 거래명세표 인쇄
function printTransactionStatement() {
    const content = document.getElementById('transactionStatementContent');
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
        <head>
            <title>거래명세표</title>
            <style>
                body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin: 20px; }
                .bill-header { text-align: center; padding: 2rem 0; border-bottom: 2px solid #4a5568; margin-bottom: 2rem; }
                .bill-title { font-size: 2rem; font-weight: bold; margin-bottom: 1rem; }
                .bill-info { display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; margin-bottom: 2rem; }
                .bill-info-item { background: #f8fafc; padding: 1rem; border-radius: 8px; }
                .bill-table { width: 100%; border-collapse: collapse; margin-bottom: 2rem; }
                .bill-table th, .bill-table td { padding: 1rem; text-align: left; border: 1px solid #e2e8f0; }
                .bill-table th { background: #4a5568; color: white; font-weight: 600; }
                .bill-table tr:nth-child(even) { background: #f8fafc; }
                .bill-total { background: #667eea; color: white; font-weight: 600; }
                @media print {
                    body { margin: 0; }
                    .bill-info { grid-template-columns: 1fr 1fr; }
                }
            </style>
        </head>
        <body>
            ${content.innerHTML}
        </body>
        </html>
    `);
    printWindow.document.close();
    printWindow.print();
}

// 거래명세표 Excel 내보내기
async function exportTransactionStatementToExcel() {
    const modalTitle = document.getElementById('modalTitle').textContent;
    const schoolName = modalTitle.split(' - ')[1] || '알 수 없는 학교';
    const selectedDate = modalTitle.split(' - ')[0] || new Date().toISOString().split('T')[0];
    
    try {
        const response = await fetch(`/api/transaction-statement/export?schoolName=${encodeURIComponent(schoolName)}&date=${selectedDate}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.ok) {
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `거래명세표_${schoolName}_${selectedDate}.xlsx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
            showMessage('엑셀 파일이 다운로드되었습니다', 'success');
        } else {
            const errorData = await response.json();
            showMessage(errorData.error || '엑셀 내보내기에 실패했습니다', 'error');
        }
    } catch (error) {
        console.error('거래명세표 엑셀 내보내기 오류:', error);
        showMessage('엑셀 내보내기 중 오류가 발생했습니다', 'error');
    }
}

// 발주관리 옵션 로드
function loadOrderManagementOptions() {
    const yearSelect = document.getElementById('orderManagementYear');
    const daySelect = document.getElementById('orderManagementDay');
    
    if (yearSelect) {
        // 년도 옵션 채우기 (현재 년도부터 5년 전까지)
        yearSelect.innerHTML = '';
        for (let year = new Date().getFullYear(); year >= new Date().getFullYear() - 5; year--) {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = `${year}년`;
            if (year === currentYear) {
                option.selected = true;
            }
            yearSelect.appendChild(option);
        }
        
        // 월 변경 시 일자 옵션 업데이트
        const monthSelect = document.getElementById('orderManagementMonth');
        if (monthSelect) {
            monthSelect.value = currentMonth;
            monthSelect.addEventListener('change', updateOrderManagementDays);
            yearSelect.addEventListener('change', updateOrderManagementDays);
            updateOrderManagementDays(); // 초기 로드
        }
    }
}

// 발주관리 일자 옵션 업데이트
function updateOrderManagementDays() {
    const yearSelect = document.getElementById('orderManagementYear');
    const monthSelect = document.getElementById('orderManagementMonth');
    const daySelect = document.getElementById('orderManagementDay');
    
    if (!yearSelect || !monthSelect || !daySelect) return;
    
    const year = parseInt(yearSelect.value);
    const month = parseInt(monthSelect.value);
    const daysInMonth = new Date(year, month, 0).getDate();
    
    daySelect.innerHTML = '<option value="">전체 날짜</option>';
    
    for (let day = 1; day <= daysInMonth; day++) {
        const option = document.createElement('option');
        option.value = day;
        option.textContent = `${day}일`;
        daySelect.appendChild(option);
    }
}

// 정산 옵션 로드 (기존 함수가 없다면 추가)
function loadSettlementOptions() {
    // 학교별 정산 년도 설정
    const settlementYearSelect = document.getElementById('settlementYear');
    if (settlementYearSelect && settlementYearSelect.innerHTML === '') {
        for (let year = new Date().getFullYear(); year >= new Date().getFullYear() - 5; year--) {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = `${year}년`;
            if (year === currentYear) {
                option.selected = true;
            }
            settlementYearSelect.appendChild(option);
        }
    }
    
    // 전체 정산 년도 설정
    const totalSettlementYearSelect = document.getElementById('totalSettlementYear');
    if (totalSettlementYearSelect && totalSettlementYearSelect.innerHTML === '') {
        for (let year = new Date().getFullYear(); year >= new Date().getFullYear() - 5; year--) {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = `${year}년`;
            if (year === currentYear) {
                option.selected = true;
            }
            totalSettlementYearSelect.appendChild(option);
        }
    }
    
    // 학교 옵션도 로드
    loadSchoolOptions();
}

// 급식달력 인쇄
function printCalendar() {
    const calendarView = document.getElementById('calendarView');
    const currentMonthText = document.getElementById('currentMonth').textContent;
    const schoolFilter = document.getElementById('schoolFilter');
    const selectedSchool = schoolFilter.options[schoolFilter.selectedIndex].text;
    const title = selectedSchool === '전체 학교' ? `급식 달력 - ${currentMonthText}` : `급식 달력 - ${selectedSchool} (${currentMonthText})`;
    
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>${title}</title>
            <meta charset="UTF-8">
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                h2 { text-align: center; margin-bottom: 30px; }
                .calendar { 
                    display: grid; 
                    grid-template-columns: repeat(7, 1fr); 
                    gap: 2px; 
                    border: 2px solid #333;
                    page-break-inside: avoid;
                }
                .calendar-header { 
                    background: #667eea; 
                    color: white; 
                    padding: 10px; 
                    text-align: center; 
                    font-weight: bold;
                    border: 1px solid #333;
                }
                .calendar-day { 
                    min-height: 80px; 
                    padding: 5px; 
                    border: 1px solid #ccc; 
                    background: white;
                    font-size: 12px;
                }
                .day-header { font-weight: bold; margin-bottom: 5px; }
                .meal-item { margin-bottom: 2px; font-size: 10px; }
                .price { color: #666; }
                @media print {
                    body { margin: 0; }
                    .calendar { gap: 1px; }
                }
            </style>
        </head>
        <body>
            <h2>${title}</h2>
            ${calendarView.outerHTML}
        </body>
        </html>
    `);
    printWindow.document.close();
    setTimeout(() => {
        printWindow.print();
        printWindow.close();
    }, 500);
}