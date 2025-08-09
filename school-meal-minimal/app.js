// 환경변수 로드
require('dotenv').config();

const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const iconv = require('iconv-lite');
const XLSX = require('xlsx');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-key-change-me';

// 로깅 설정
const LOG_LEVEL = process.env.LOG_LEVEL || 'info';
const isDevelopment = process.env.NODE_ENV === 'development';

// 로깅 함수
function log(level, message, ...args) {
    const timestamp = new Date().toISOString();
    const levels = { error: 0, warn: 1, info: 2, debug: 3 };
    const currentLevel = levels[LOG_LEVEL] || 2;
    
    if (levels[level] <= currentLevel) {
        console.log(`[${timestamp}] ${level.toUpperCase()}: ${message}`, ...args);
    }
}

log('info', '🚀 학교급식 정산시스템 시작 중...');

// 미들웨어 설정
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// 업로드 디렉토리 생성
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// 파일 업로드 설정
const storage = multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
        const timestamp = Date.now();
        // 파일명 인코딩 처리 개선
        let originalName;
        try {
            originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
        } catch (error) {
            // 인코딩 실패 시 원본 사용
            originalName = file.originalname;
        }
        cb(null, `${timestamp}-${originalName}`);
    }
});

const upload = multer({ 
    storage,
    limits: {
        fileSize: parseInt(process.env.MAX_FILE_SIZE?.replace('MB', '')) * 1024 * 1024 || 10 * 1024 * 1024, // 10MB 기본값
        files: 1 // 한 번에 1개 파일만 업로드
    },
    fileFilter: (req, file, cb) => {
        // 확장자 검사
        const allowedTypes = process.env.ALLOWED_FILE_TYPES?.split(',') || ['.txt', '.csv'];
        const ext = path.extname(file.originalname).toLowerCase();
        
        // MIME 타입 검사 추가
        const allowedMimeTypes = ['text/plain', 'text/csv', 'application/csv'];
        
        // 파일명에 악의적인 문자 검사
        const dangerousChars = /[<>:"|?*\x00-\x1f]/;
        const dangerousNames = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9', 'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'];
        const baseName = path.basename(file.originalname, ext).toUpperCase();
        
        if (!allowedTypes.includes(ext)) {
            return cb(new Error('지원하지 않는 파일 확장자입니다.'));
        }
        
        if (!allowedMimeTypes.includes(file.mimetype)) {
            return cb(new Error('지원하지 않는 파일 타입입니다.'));
        }
        
        if (dangerousChars.test(file.originalname)) {
            return cb(new Error('파일명에 사용할 수 없는 문자가 포함되어 있습니다.'));
        }
        
        if (dangerousNames.includes(baseName)) {
            return cb(new Error('사용할 수 없는 파일명입니다.'));
        }
        
        cb(null, true);
    }
});

// SQLite 데이터베이스 설정
const dbPath = path.join(__dirname, 'school_meals.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('❌ 데이터베이스 연결 오류:', err.message);
        process.exit(1);
    } else {
        log('info', '✅ SQLite 데이터베이스에 연결되었습니다.');
        initializeDatabase();
    }
});

// 데이터베이스 초기화
function initializeDatabase() {
    log('info', '📊 데이터베이스 초기화 중...');
    
    // 동기적으로 테이블 생성 (순서 보장)
    db.serialize(() => {
        // 관리자 테이블
        db.run(`
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                name TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `, (err) => {
            if (err) {
                console.error('❌ 관리자 테이블 생성 오류:', err);
            } else {
                log('debug', '✅ 관리자 테이블 생성됨');
                
                // 테이블 생성 후 기본 관리자 계정 생성
                const hashedPassword = bcrypt.hashSync('admin123', 10);
                db.run(`
                    INSERT OR IGNORE INTO admins (username, password, name)
                    VALUES (?, ?, ?)
                `, ['admin', hashedPassword, '시스템 관리자'], function(err) {
                    if (err) {
                        console.error('❌ 기본 관리자 계정 생성 오류:', err);
                    } else if (this.changes > 0) {
                        log('info', '✅ 기본 관리자 계정이 생성되었습니다. (admin/admin123)');
                    } else {
                        log('debug', '✅ 기본 관리자 계정이 이미 존재합니다.');
                    }
                });
            }
        });

        // 학교 테이블
        db.run(`
            CREATE TABLE IF NOT EXISTS schools (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                code TEXT,
                admin_office_phone TEXT,
                admin_office_email TEXT,
                manager_name TEXT,
                manager_phone TEXT,
                manager_email TEXT,
                delivery_sequence INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `, (err) => {
            if (err) {
                console.error('❌ 학교 테이블 생성 오류:', err);
            } else {
                log('debug', '✅ 학교 테이블 생성됨');
                // 기존 테이블에 새 컬럼이 없다면 추가
                db.run(`ALTER TABLE schools ADD COLUMN admin_office_phone TEXT`, () => {});
                db.run(`ALTER TABLE schools ADD COLUMN admin_office_email TEXT`, () => {});
                db.run(`ALTER TABLE schools ADD COLUMN manager_name TEXT`, () => {});
                db.run(`ALTER TABLE schools ADD COLUMN manager_phone TEXT`, () => {});
                db.run(`ALTER TABLE schools ADD COLUMN manager_email TEXT`, () => {});
                db.run(`ALTER TABLE schools ADD COLUMN delivery_sequence INTEGER DEFAULT 0`, () => {});
            }
        });

        // 급식 데이터 테이블
        db.run(`
            CREATE TABLE IF NOT EXISTS meal_data (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                school_id INTEGER,
                inspection_date TEXT,
                meal_date TEXT,
                meal_type TEXT,
                food_item TEXT,
                unit_info TEXT,
                attribute_info TEXT,
                quantity INTEGER,
                product_name TEXT,
                unit_price REAL DEFAULT 0,
                selling_price REAL DEFAULT 0,
                total_amount REAL DEFAULT 0,
                order_checked INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (school_id) REFERENCES schools(id)
            )
        `, (err) => {
            if (err) {
                console.error('❌ 급식 데이터 테이블 생성 오류:', err);
            } else {
                log('debug', '✅ 급식 데이터 테이블 생성됨');
                // 기존 테이블에 새 컬럼이 없다면 추가
                db.run(`ALTER TABLE meal_data ADD COLUMN product_name TEXT`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN unit_price REAL DEFAULT 0`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN selling_price REAL DEFAULT 0`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN total_amount REAL DEFAULT 0`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN order_checked INTEGER DEFAULT 0`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP`, () => {});
                db.run(`ALTER TABLE meal_data ADD COLUMN updated_by INTEGER`, () => {});
            }
        });

        // 변경 히스토리 테이블
        db.run(`
            CREATE TABLE IF NOT EXISTS change_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                meal_data_id INTEGER,
                field_name TEXT,
                old_value TEXT,
                new_value TEXT,
                changed_by INTEGER,
                changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (meal_data_id) REFERENCES meal_data(id),
                FOREIGN KEY (changed_by) REFERENCES admins(id)
            )
        `, (err) => {
            if (err) {
                console.error('❌ 변경 히스토리 테이블 생성 오류:', err);
            } else {
                console.log('✅ 변경 히스토리 테이블 생성됨');
            }
        });

        // 정산 데이터 테이블 추가
        db.run(`
            CREATE TABLE IF NOT EXISTS settlement_data (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                school_id INTEGER,
                settlement_month TEXT,
                meal_data_id INTEGER,
                product_name TEXT,
                food_item TEXT,
                quantity INTEGER,
                order_checked INTEGER DEFAULT 0,
                cost_price REAL DEFAULT 0,
                selling_price REAL DEFAULT 0,
                total_amount REAL DEFAULT 0,
                margin REAL DEFAULT 0,
                deposit_date TEXT,
                deposit_amount REAL DEFAULT 0,
                balance REAL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (school_id) REFERENCES schools(id),
                FOREIGN KEY (meal_data_id) REFERENCES meal_data(id)
            )
        `, (err) => {
            if (err) {
                console.error('❌ 정산 데이터 테이블 생성 오류:', err);
            } else {
                console.log('✅ 정산 데이터 테이블 생성됨');
                // 기존 테이블에 새 컬럼이 없다면 추가
                db.run(`ALTER TABLE settlement_data ADD COLUMN food_item TEXT`, () => {});
                db.run(`ALTER TABLE settlement_data ADD COLUMN order_checked INTEGER DEFAULT 0`, () => {});
            }
        });

        // 전체정산 입금내역 테이블 추가
        db.run(`
            CREATE TABLE IF NOT EXISTS total_settlement_deposits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                school_id INTEGER,
                settlement_month TEXT,
                deposit_date TEXT,
                deposit_amount REAL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (school_id) REFERENCES schools(id),
                UNIQUE(school_id, settlement_month)
            )
        `, (err) => {
            if (err) {
                console.error('❌ 전체정산 입금내역 테이블 생성 오류:', err);
            } else {
                console.log('✅ 전체정산 입금내역 테이블 생성됨');
            }
        });

        // 업로드 히스토리 테이블 추가
        db.run(`
            CREATE TABLE IF NOT EXISTS upload_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                school_id INTEGER,
                original_filename TEXT,
                upload_timestamp TEXT,
                data_count INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (school_id) REFERENCES schools(id)
            )
        `, (err) => {
            if (err) {
                console.error('❌ 업로드 히스토리 테이블 생성 오류:', err);
            } else {
                console.log('✅ 업로드 히스토리 테이블 생성됨');
            }
        });

        // 백업 히스토리 테이블 추가
        db.run(`
            CREATE TABLE IF NOT EXISTS backup_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                backup_date TEXT UNIQUE,
                backup_file TEXT,
                school_count INTEGER DEFAULT 0,
                total_records INTEGER DEFAULT 0,
                status TEXT DEFAULT 'pending',
                error_message TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `, (err) => {
            if (err) {
                console.error('❌ 백업 히스토리 테이블 생성 오류:', err);
            } else {
                console.log('✅ 백업 히스토리 테이블 생성됨');
            }
        });
    });

    // 테이블 구조 업데이트 (누락된 컬럼 추가)
    updateDatabaseSchema();
    
    // 인덱스 생성
    createDatabaseIndexes();
    log('info', '✅ 데이터베이스 초기화 완료');
}

// 데이터베이스 스키마 업데이트 (누락된 컬럼 추가)
function updateDatabaseSchema() {
    log('info', '📊 데이터베이스 스키마 업데이트 중...');
    
    db.serialize(() => {
        // meal_data 테이블에 product_real_name 컬럼 추가
        db.run(`
            ALTER TABLE meal_data 
            ADD COLUMN product_real_name TEXT DEFAULT NULL
        `, (err) => {
            if (err) {
                // 컬럼이 이미 존재하는 경우 무시
                if (!err.message.includes('duplicate column name')) {
                    log('error', 'product_real_name 컬럼 추가 오류:', err.message);
                }
            } else {
                log('debug', '✅ product_real_name 컬럼 추가 완료');
            }
        });
        
        // meal_data 테이블에 updated_by 컬럼 추가 (변경자 추적용)
        db.run(`
            ALTER TABLE meal_data 
            ADD COLUMN updated_by INTEGER DEFAULT NULL
        `, (err) => {
            if (err) {
                // 컬럼이 이미 존재하는 경우 무시
                if (!err.message.includes('duplicate column name')) {
                    log('error', 'updated_by 컬럼 추가 오류:', err.message);
                }
            } else {
                log('debug', '✅ updated_by 컬럼 추가 완료');
            }
        });
        
        log('info', '✅ 데이터베이스 스키마 업데이트 완료');
    });
}

// 데이터베이스 인덱스 생성
function createDatabaseIndexes() {
    log('info', '📊 데이터베이스 인덱스 생성 중...');
    
    db.serialize(() => {
        // meal_data 테이블 인덱스
        db.run('CREATE INDEX IF NOT EXISTS idx_meal_data_school_id ON meal_data(school_id)');
        db.run('CREATE INDEX IF NOT EXISTS idx_meal_data_meal_date ON meal_data(meal_date)');
        db.run('CREATE INDEX IF NOT EXISTS idx_meal_data_inspection_date ON meal_data(inspection_date)');
        db.run('CREATE INDEX IF NOT EXISTS idx_meal_data_meal_type ON meal_data(meal_type)');
        
        // settlement_data 테이블 인덱스
        db.run('CREATE INDEX IF NOT EXISTS idx_settlement_school_id ON settlement_data(school_id)');
        db.run('CREATE INDEX IF NOT EXISTS idx_settlement_month ON settlement_data(settlement_month)');
        db.run('CREATE INDEX IF NOT EXISTS idx_settlement_meal_data_id ON settlement_data(meal_data_id)');
        
        // change_history 테이블 인덱스
        db.run('CREATE INDEX IF NOT EXISTS idx_change_history_meal_data_id ON change_history(meal_data_id)');
        db.run('CREATE INDEX IF NOT EXISTS idx_change_history_timestamp ON change_history(changed_at)');
        
        // upload_history 테이블 인덱스
        db.run('CREATE INDEX IF NOT EXISTS idx_upload_history_school_id ON upload_history(school_id)');
        db.run('CREATE INDEX IF NOT EXISTS idx_upload_history_timestamp ON upload_history(upload_timestamp)');
        
        // backup_history 테이블 인덱스
        db.run('CREATE INDEX IF NOT EXISTS idx_backup_history_date ON backup_history(backup_date)');
        
        log('info', '✅ 데이터베이스 인덱스 생성 완료');
    });
}

// =================== 자동 백업 시스템 ===================

// 백업 디렉토리 생성
const backupDir = path.join(__dirname, 'backups');
if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
    console.log('✅ 백업 디렉토리 생성됨:', backupDir);
}

// 자동 백업 함수
async function performAutoBackup() {
    try {
        console.log('🔄 자동 백업 시작:', new Date().toLocaleString());
        
        const backupDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD 형식
        const backupFileName = `school_meal_backup_${backupDate}.xlsx`;
        const backupFilePath = path.join(backupDir, backupFileName);
        
        // 모든 학교 목록 조회
        const schools = await new Promise((resolve, reject) => {
            db.all('SELECT * FROM schools ORDER BY name', (err, schools) => {
                if (err) reject(err);
                else resolve(schools);
            });
        });
        
        const workbook = XLSX.utils.book_new();
        
        // 각 학교별 데이터를 시트로 생성
        for (const school of schools) {
            try {
                // 해당 학교의 모든 급식 데이터 조회
                const mealData = await new Promise((resolve, reject) => {
                    db.all(`
                        SELECT 
                            inspection_date as '검수예정일자',
                            meal_date as '급식일자',
                            meal_type as '식사구분',
                            food_item as '식품',
                            unit_info as '단위정보',
                            attribute_info as '속성정보',
                            quantity as '수량',
                            product_name as '제품실명',
                            unit_price as '원가',
                            selling_price as '판매가',
                            total_amount as '합계',
                            order_checked as '발주확인',
                            created_at as '생성일시',
                            updated_at as '수정일시'
                        FROM meal_data 
                        WHERE school_id = ? 
                        ORDER BY inspection_date, meal_type, food_item
                    `, [school.id], (err, data) => {
                        if (err) reject(err);
                        else resolve(data);
                    });
                });
                
                if (mealData.length > 0) {
                    const worksheet = XLSX.utils.json_to_sheet(mealData);
                    
                    // 컬럼 너비 설정
                    const colWidths = [
                        { wch: 12 }, // 검수예정일자
                        { wch: 12 }, // 급식일자
                        { wch: 8 },  // 식사구분
                        { wch: 25 }, // 식품
                        { wch: 15 }, // 단위정보
                        { wch: 20 }, // 속성정보
                        { wch: 8 },  // 수량
                        { wch: 25 }, // 제품실명
                        { wch: 10 }, // 원가
                        { wch: 10 }, // 판매가
                        { wch: 12 }, // 합계
                        { wch: 8 },  // 발주확인
                        { wch: 18 }, // 생성일시
                        { wch: 18 }  // 수정일시
                    ];
                    worksheet['!cols'] = colWidths;
                    
                    // 안전한 시트명 생성 (특수문자 제거)
                    const safeName = school.name.replace(/[\/\\\?\*\[\]]/g, '').substring(0, 31);
                    XLSX.utils.book_append_sheet(workbook, worksheet, safeName);
                }
            } catch (schoolErr) {
                console.error(`학교 ${school.name} 백업 오류:`, schoolErr);
            }
        }
        
        // 전체 통계 시트 추가
        try {
            const statsData = await new Promise((resolve, reject) => {
                db.all(`
                    SELECT 
                        s.name as '학교명',
                        COUNT(md.id) as '총_데이터수',
                        COUNT(CASE WHEN md.quantity > 0 THEN 1 END) as '유효_데이터수',
                        SUM(CASE WHEN md.quantity > 0 THEN md.quantity END) as '총_수량',
                        AVG(md.selling_price) as '평균_판매가',
                        MIN(md.inspection_date) as '최초_날짜',
                        MAX(md.inspection_date) as '최종_날짜'
                    FROM schools s
                    LEFT JOIN meal_data md ON s.id = md.school_id
                    GROUP BY s.id, s.name
                    ORDER BY s.name
                `, (err, stats) => {
                    if (err) reject(err);
                    else resolve(stats);
                });
            });
            
            if (statsData.length > 0) {
                const statsSheet = XLSX.utils.json_to_sheet(statsData);
                const statsColWidths = [
                    { wch: 20 }, // 학교명
                    { wch: 12 }, // 총_데이터수
                    { wch: 12 }, // 유효_데이터수
                    { wch: 12 }, // 총_수량
                    { wch: 12 }, // 평균_판매가
                    { wch: 12 }, // 최초_날짜
                    { wch: 12 }  // 최종_날짜
                ];
                statsSheet['!cols'] = statsColWidths;
                XLSX.utils.book_append_sheet(workbook, statsSheet, '전체통계');
            }
        } catch (statsErr) {
            console.error('통계 데이터 백업 오류:', statsErr);
        }
        
        // 파일 저장
        XLSX.writeFile(workbook, backupFilePath);
        
        // 백업 기록 저장
        db.run(`
            INSERT OR REPLACE INTO backup_history (backup_date, backup_file, school_count, total_records, status)
            VALUES (?, ?, ?, ?, ?)
        `, [
            backupDate,
            backupFileName,
            schools.length,
            0, // 총 레코드 수는 별도 계산 필요시 추가
            'success'
        ], (err) => {
            if (err) {
                console.error('백업 기록 저장 오류:', err);
            }
        });
        
        console.log(`✅ 자동 백업 완료: ${backupFileName}`);
        console.log(`📊 백업 통계: ${schools.length}개 학교`);
        
        // 7일 이상 된 백업 파일 정리
        cleanupOldBackups();
        
    } catch (error) {
        console.error('❌ 자동 백업 실패:', error);
        
        // 실패 기록 저장
        const backupDate = new Date().toISOString().split('T')[0];
        db.run(`
            INSERT OR REPLACE INTO backup_history (backup_date, backup_file, school_count, total_records, status, error_message)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            backupDate,
            null,
            0,
            0,
            'failed',
            error.message
        ]);
    }
}

// 오래된 백업 파일 정리 (7일 이상)
function cleanupOldBackups() {
    try {
        const files = fs.readdirSync(backupDir);
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - 7); // 7일 전
        
        let deletedCount = 0;
        files.forEach(file => {
            if (file.startsWith('school_meal_backup_') && file.endsWith('.xlsx')) {
                const filePath = path.join(backupDir, file);
                const stats = fs.statSync(filePath);
                
                if (stats.mtime < cutoffDate) {
                    fs.unlinkSync(filePath);
                    deletedCount++;
                }
            }
        });
        
        if (deletedCount > 0) {
            console.log(`🗑️ 오래된 백업 파일 ${deletedCount}개 삭제됨`);
        }
    } catch (error) {
        console.error('백업 파일 정리 오류:', error);
    }
}

// 백업 히스토리 테이블 생성 (초기화 함수에 추가해야 함)
// initializeDatabase 함수에서 호출됨

// JWT 인증 미들웨어
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        console.log('❌ 인증 실패: 토큰이 없습니다');
        return res.status(401).json({ 
            error: '로그인이 필요합니다',
            details: '토큰이 제공되지 않았습니다'
        });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            console.log('❌ 토큰 검증 실패:', err.message);
            if (err.name === 'TokenExpiredError') {
                return res.status(401).json({ 
                    error: '토큰이 만료되었습니다',
                    details: '다시 로그인해주세요'
                });
            } else if (err.name === 'JsonWebTokenError') {
                return res.status(403).json({ 
                    error: '유효하지 않은 토큰입니다',
                    details: '토큰 형식이 올바르지 않습니다'
                });
            } else {
                return res.status(403).json({ 
                    error: '토큰 인증에 실패했습니다',
                    details: err.message
                });
            }
        }
        
        req.user = user;
        console.log('✅ 토큰 인증 성공:', user.username);
        next();
    });
};

// 급식 데이터 파싱 함수
function parseMealData(content, schoolId) {
    console.log('📝 급식 데이터 파싱 시작...');
    const lines = content.split('\n');
    const parsedData = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        
        // 빈 줄이나 헤더 줄 건너뛰기
        if (!line || line.includes('검수예정일자') || line.includes('식품명') || line.includes('구분')) {
            continue;
        }
        
        try {
            console.log(`파싱 중인 라인 ${i + 1}: "${line}"`);
            
            // 탭 또는 여러 공백으로 구분된 데이터 파싱
            let parts = line.split('\t');
            if (parts.length < 3) {
                // 탭이 없으면 공백으로 분리 시도
                parts = line.split(/\s+/);
            }
            
            console.log(`분리된 파트 개수: ${parts.length}`, parts);
            
            if (parts.length >= 3) {
                let inspectionDate = '';
                let mealDate = '';
                
                // 다양한 날짜 형식 처리
                const firstPart = parts[0];
                
                // 패턴 1: "2025-01-07 (2025-01-08)" 형식
                const dateMatch1 = firstPart.match(/(\d{4}-\d{2}-\d{2})\s*\((\d{4}-\d{2}-\d{2})\)/);
                if (dateMatch1) {
                    inspectionDate = dateMatch1[1];
                    mealDate = dateMatch1[2];
                }
                
                // 패턴 2: "2025-01-07" 형식 (검수예정일자만)
                else {
                    const dateMatch2 = firstPart.match(/(\d{4}-\d{2}-\d{2})/);
                    if (dateMatch2) {
                        inspectionDate = dateMatch2[1];
                        mealDate = dateMatch2[1]; // 동일한 날짜로 설정
                    }
                }
                
                // 패턴 3: 첫 번째 파트에 날짜가 없으면 다른 파트에서 찾기
                if (!inspectionDate) {
                    for (let j = 0; j < Math.min(parts.length, 3); j++) {
                        const dateMatch = parts[j].match(/(\d{4}-\d{2}-\d{2})/);
                        if (dateMatch) {
                            inspectionDate = dateMatch[1];
                            mealDate = dateMatch[1];
                            break;
                        }
                    }
                }
                
                if (inspectionDate) {
                    const mealType = parts[1] || '';
                    const foodItem = parts[2] || '';
                    const unitInfo = parts[3] || '';
                    const attributeInfo = parts.length > 6 ? parts[6] : '';
                    
                    // 수량은 마지막 숫자형 파트에서 찾기
                    let quantity = 0;
                    for (let j = parts.length - 1; j >= 0; j--) {
                        const num = parseInt(parts[j].replace(/[^\d]/g, ''));
                        if (!isNaN(num) && num > 0) {
                            quantity = num;
                            break;
                        }
                    }

                    if (mealType && foodItem) {
                        console.log(`파싱 성공: ${inspectionDate} - ${mealType} - ${foodItem}`);
                        parsedData.push({
                            schoolId: parseInt(schoolId),
                            inspectionDate,
                            mealDate,
                            mealType: mealType.trim(),
                            foodItem: foodItem.trim(),
                            unitInfo: unitInfo.trim(),
                            attributeInfo: attributeInfo.trim(),
                            quantity
                        });
                    } else {
                        console.log(`파싱 실패: 필수 데이터 누락 - mealType: "${mealType}", foodItem: "${foodItem}"`);
                    }
                } else {
                    console.log(`파싱 실패: 날짜를 찾을 수 없음 - "${line}"`);
                }
            } else {
                console.log(`파싱 건너뜀: 파트 개수 부족 (${parts.length}개)`);
            }
        } catch (error) {
            console.error(`라인 ${i + 1} 파싱 오류:`, error.message);
        }
    }
    
    console.log(`✅ ${parsedData.length}개의 데이터가 파싱되었습니다.`);
    if (parsedData.length > 0) {
        console.log('첫 번째 파싱된 데이터 샘플:', parsedData[0]);
    }
    return parsedData;
}

// === API 라우트 ===

// 로그인
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    console.log(`🔐 로그인 시도: ${username}`);

    if (!username || !password) {
        return res.status(400).json({ error: '사용자명과 비밀번호를 입력해주세요' });
    }

    db.get('SELECT * FROM admins WHERE username = ?', [username], (err, user) => {
        if (err) {
            console.error('로그인 쿼리 오류:', err);
            return res.status(500).json({ error: '서버 오류' });
        }

        if (!user || !bcrypt.compareSync(password, user.password)) {
            console.log(`❌ 로그인 실패: ${username}`);
            return res.status(401).json({ error: '잘못된 사용자명 또는 비밀번호' });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username }, 
            JWT_SECRET,
            { expiresIn: '24h' }
        );

        console.log(`✅ 로그인 성공: ${username}`);
        res.json({
            token,
            user: {
                id: user.id,
                username: user.username,
                name: user.name
            }
        });
    });
});

// 학교 목록 조회
app.get('/api/schools', authenticateToken, (req, res) => {
    db.all('SELECT * FROM schools ORDER BY delivery_sequence, name', (err, schools) => {
        if (err) {
            console.error('학교 목록 조회 오류:', err);
            return res.status(500).json({ error: '학교 목록 조회 실패' });
        }
        res.json(schools);
    });
});

// 학교 추가
app.post('/api/schools', authenticateToken, (req, res) => {
    const { 
        name, 
        code, 
        admin_office_phone, 
        admin_office_email, 
        manager_name, 
        manager_phone, 
        manager_email 
    } = req.body;
    console.log(`🏫 학교 추가 요청: ${name}`);

    if (!name) {
        return res.status(400).json({ error: '학교명을 입력해주세요' });
    }

    db.run(`
        INSERT INTO schools (
            name, code, admin_office_phone, admin_office_email, 
            manager_name, manager_phone, manager_email
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
        name, 
        code || null, 
        admin_office_phone || null, 
        admin_office_email || null, 
        manager_name || null, 
        manager_phone || null, 
        manager_email || null
    ], function(err) {
        if (err) {
            if (err.code === 'SQLITE_CONSTRAINT') {
                return res.status(400).json({ error: '이미 존재하는 학교입니다' });
            }
            console.error('학교 추가 오류:', err);
            return res.status(500).json({ error: '학교 추가 실패' });
        }

        console.log(`✅ 학교 추가 완료: ${name}`);
        res.json({
            id: this.lastID,
            name,
            code,
            admin_office_phone,
            admin_office_email,
            manager_name,
            manager_phone,
            manager_email,
            message: '학교가 성공적으로 추가되었습니다'
        });
    });
});

// 학교 배달순번 업데이트
app.put('/api/schools/:id/delivery-sequence', authenticateToken, (req, res) => {
    const schoolId = req.params.id;
    const { deliverySequence } = req.body;
    
    if (typeof deliverySequence !== 'number') {
        return res.status(400).json({ error: '유효한 배달순번을 입력해주세요' });
    }
    
    db.run(
        'UPDATE schools SET delivery_sequence = ? WHERE id = ?',
        [deliverySequence, schoolId],
        function(err) {
            if (err) {
                console.error('배달순번 업데이트 오류:', err);
                return res.status(500).json({ error: '배달순번 업데이트 실패' });
            }
            
            if (this.changes === 0) {
                return res.status(404).json({ error: '해당 학교를 찾을 수 없습니다' });
            }
            
            console.log(`✅ 학교 배달순번 업데이트 완료: ID ${schoolId}, 순번 ${deliverySequence}`);
            res.json({ message: '배달순번이 성공적으로 업데이트되었습니다' });
        }
    );
});

// 학교 정보 수정
app.put('/api/schools/:id', authenticateToken, (req, res) => {
    const schoolId = req.params.id;
    const { 
        name, 
        code, 
        admin_office_phone, 
        admin_office_email, 
        manager_name, 
        manager_phone, 
        manager_email,
        delivery_sequence 
    } = req.body;
    
    console.log(`🏫 학교 정보 수정 요청: ID ${schoolId}`);
    
    if (!name || !name.trim()) {
        return res.status(400).json({ error: '학교명을 입력해주세요' });
    }
    
    db.run(`
        UPDATE schools SET 
            name = ?, code = ?, admin_office_phone = ?, admin_office_email = ?, 
            manager_name = ?, manager_phone = ?, manager_email = ?, delivery_sequence = ?
        WHERE id = ?
    `, [
        name.trim(), 
        code || null, 
        admin_office_phone || null, 
        admin_office_email || null, 
        manager_name || null, 
        manager_phone || null, 
        manager_email || null,
        delivery_sequence || 0,
        schoolId
    ], function(err) {
        if (err) {
            if (err.code === 'SQLITE_CONSTRAINT') {
                return res.status(400).json({ error: '이미 존재하는 학교명입니다' });
            }
            console.error('학교 수정 오류:', err);
            return res.status(500).json({ error: '학교 수정 실패' });
        }
        
        if (this.changes === 0) {
            return res.status(404).json({ error: '해당 학교를 찾을 수 없습니다' });
        }
        
        console.log(`✅ 학교 정보 수정 완료: ID ${schoolId}, 이름 ${name}`);
        res.json({
            message: '학교 정보가 성공적으로 수정되었습니다'
        });
    });
});

// 파일 업로드 및 데이터 파싱
app.post('/api/upload', authenticateToken, upload.single('file'), (req, res) => {
    const { schoolId } = req.body;
    console.log(`📁 파일 업로드 요청: 학교ID ${schoolId}`);

    if (!req.file) {
        return res.status(400).json({ error: '파일을 선택해주세요' });
    }

    if (!schoolId) {
        return res.status(400).json({ error: '학교를 선택해주세요' });
    }

    try {
        // 파일 읽기 (한글 인코딩 처리)
        let content;
        try {
            const rawData = fs.readFileSync(req.file.path);
            
            // 다양한 인코딩 시도
            try {
                // EUC-KR 시도 (한국어 파일의 일반적인 인코딩)
                content = iconv.decode(rawData, 'euc-kr');
                console.log('📝 EUC-KR 인코딩으로 파일 읽기 성공');
            } catch (eucError) {
                try {
                    // CP949 시도
                    content = iconv.decode(rawData, 'cp949');
                    console.log('📝 CP949 인코딩으로 파일 읽기 성공');
                } catch (cp949Error) {
                    // UTF-8 시도
                    content = rawData.toString('utf8');
                    console.log('📝 UTF-8 인코딩으로 파일 읽기 성공');
                }
            }
        } catch (fileError) {
            console.error('파일 읽기 오류:', fileError);
            return res.status(500).json({ error: '파일을 읽을 수 없습니다' });
        }

        const parsedData = parseMealData(content, schoolId);

        if (parsedData.length === 0) {
            return res.status(400).json({ error: '파싱할 수 있는 데이터가 없습니다' });
        }

        // 데이터베이스에 저장
        const stmt = db.prepare(`
            INSERT INTO meal_data 
            (school_id, inspection_date, meal_date, meal_type, food_item, unit_info, attribute_info, quantity)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        let insertedCount = 0;
        parsedData.forEach((data) => {
            stmt.run([
                data.schoolId,
                data.inspectionDate,
                data.mealDate,
                data.mealType,
                data.foodItem,
                data.unitInfo,
                data.attributeInfo,
                data.quantity
            ], (err) => {
                if (!err) insertedCount++;
            });
        });

        stmt.finalize();

        // 업로드 히스토리 기록
        const uploadTimestamp = new Date().toISOString();
        // 파일명 인코딩 처리
        let originalFilename;
        try {
            originalFilename = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        } catch (error) {
            originalFilename = req.file.originalname;
        }
        
        db.run(`
            INSERT INTO upload_history (school_id, original_filename, upload_timestamp, data_count)
            VALUES (?, ?, ?, ?)
        `, [schoolId, originalFilename, uploadTimestamp, insertedCount], (historyErr) => {
            if (historyErr) {
                console.error('업로드 히스토리 저장 오류:', historyErr);
            } else {
                console.log('✅ 업로드 히스토리 저장됨:', originalFilename);
            }
        });

        // 임시 파일 삭제
        fs.unlinkSync(req.file.path);

        console.log(`✅ 데이터 업로드 완료: ${insertedCount}개`);
        res.json({
            message: `${insertedCount}개의 데이터가 성공적으로 업로드되었습니다`,
            totalParsed: parsedData.length,
            inserted: insertedCount
        });

    } catch (error) {
        console.error('파일 처리 오류:', error);
        res.status(500).json({ error: '파일 처리 중 오류가 발생했습니다' });
    }
});

// 급식 데이터 조회
app.get('/api/meals', authenticateToken, (req, res) => {
    const { schoolId, year, month, schoolName, unorderedOnly } = req.query;
    
    let query = `
        SELECT md.*, s.name as school_name, s.delivery_sequence 
        FROM meal_data md 
        LEFT JOIN schools s ON md.school_id = s.id
        WHERE 1=1
    `;
    const params = [];

    // 미발주 필터링 (unorderedOnly가 'true'면 order_checked가 0인 것만, 없거나 'false'면 전체)
    if (unorderedOnly === 'true') {
        query += ' AND (md.order_checked = 0 OR md.order_checked IS NULL)';
        console.log('🔍 미발주 품목만 조회 (order_checked = 0)');
    } else {
        // 전체 조회 시에는 수량이 0보다 큰 것만 (기본 조건 유지)
        query += ' AND md.quantity > 0';
    }

    if (schoolId) {
        query += ' AND md.school_id = ?';
        params.push(schoolId);
    }

    if (schoolName) {
        query += ' AND s.name = ?';
        params.push(schoolName);
    }

    if (year && month) {
        query += ' AND md.inspection_date LIKE ?';
        params.push(`${year}-${month.padStart(2, '0')}%`);
        console.log(`📅 달력 데이터 조회 - 검수예정일자 기준: ${year}-${month.padStart(2, '0')}%`);
    }

    query += ' ORDER BY s.delivery_sequence, s.name, md.inspection_date, md.meal_type';

    db.all(query, params, (err, meals) => {
        if (err) {
            console.error('급식 데이터 조회 오류:', err);
            return res.status(500).json({ error: '급식 데이터 조회 실패' });
        }
        
        if (meals.length > 0) {
            console.log(`📊 조회된 데이터 샘플 - 검수예정일자: ${meals[0].inspection_date}, 급식일자: ${meals[0].meal_date}`);
        }
        
        console.log(`✅ 조회 완료: ${meals.length}건 (미발주 필터: ${unorderedOnly === 'true' ? 'ON' : 'OFF'})`);
        res.json(meals);
    });
});

// 통계 데이터
app.get('/api/stats', authenticateToken, (req, res) => {
    const stats = {};
    let completed = 0;
    const total = 4;

    function checkComplete() {
        completed++;
        if (completed === total) {
            res.json(stats);
        }
    }

    // 총 학교 수
    db.get('SELECT COUNT(*) as count FROM schools', (err, result) => {
        stats.totalSchools = [{ count: result ? result.count : 0 }];
        checkComplete();
    });

    // 총 급식 데이터 수
    db.get('SELECT COUNT(*) as count FROM meal_data', (err, result) => {
        stats.totalMeals = [{ count: result ? result.count : 0 }];
        checkComplete();
    });

    // 이번 달 급식 데이터 수 (검수예정일자 기준)
    const thisMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    db.get('SELECT COUNT(*) as count FROM meal_data WHERE inspection_date LIKE ?', [`${thisMonth}%`], (err, result) => {
        stats.thisMonthMeals = [{ count: result ? result.count : 0 }];
        checkComplete();
    });

    // 학교별 통계
    db.all(`
        SELECT s.name, COUNT(md.id) as meal_count 
        FROM schools s 
        LEFT JOIN meal_data md ON s.id = md.school_id 
        GROUP BY s.id, s.name
    `, (err, result) => {
        stats.schoolStats = result || [];
        checkComplete();
    });
});

// 급식 데이터 수정
app.put('/api/meals/:id', authenticateToken, (req, res) => {
    const mealId = req.params.id;
    const { quantity, product_name, unit_price, selling_price, order_checked } = req.body;
    const userId = req.user.id;
    
    console.log(`🔄 급식 데이터 수정 요청: ID ${mealId}`);
    
    // 현재 데이터 조회
    db.get('SELECT * FROM meal_data WHERE id = ?', [mealId], (err, currentData) => {
        if (err) {
            console.error('현재 데이터 조회 오류:', err);
            return res.status(500).json({ error: '데이터 조회 실패' });
        }
        
        if (!currentData) {
            return res.status(404).json({ error: '데이터를 찾을 수 없습니다' });
        }
        
        // 업데이트할 필드와 값 준비
        const updates = [];
        const params = [];
        const changes = [];
        
        if (quantity !== undefined && quantity !== currentData.quantity) {
            updates.push('quantity = ?');
            params.push(quantity);
            changes.push({ field: 'quantity', old: currentData.quantity, new: quantity });
        }
        
        if (product_name !== undefined && product_name !== currentData.product_name) {
            updates.push('product_name = ?');
            params.push(product_name);
            changes.push({ field: 'product_name', old: currentData.product_name, new: product_name });
        }
        
        if (unit_price !== undefined && unit_price !== currentData.unit_price) {
            updates.push('unit_price = ?');
            params.push(unit_price);
            changes.push({ field: 'unit_price', old: currentData.unit_price, new: unit_price });
        }
        
        if (selling_price !== undefined && selling_price !== currentData.selling_price) {
            updates.push('selling_price = ?');
            params.push(selling_price);
            changes.push({ field: 'selling_price', old: currentData.selling_price, new: selling_price });
        }
        
        if (order_checked !== undefined && order_checked !== currentData.order_checked) {
            updates.push('order_checked = ?');
            params.push(order_checked);
            changes.push({ field: 'order_checked', old: currentData.order_checked, new: order_checked });
        }
        
        // total_amount 계산 (판매가 * 수량)
        const finalQuantity = quantity !== undefined ? quantity : currentData.quantity;
        const finalSellingPrice = selling_price !== undefined ? selling_price : currentData.selling_price;
        const totalAmount = finalQuantity * finalSellingPrice;
        
        if (totalAmount !== currentData.total_amount) {
            updates.push('total_amount = ?');
            params.push(totalAmount);
            changes.push({ field: 'total_amount', old: currentData.total_amount, new: totalAmount });
        }
        
        if (updates.length === 0) {
            return res.json({ message: '변경된 데이터가 없습니다' });
        }
        
        // updated_at 필드 추가
        updates.push('updated_at = CURRENT_TIMESTAMP');
        params.push(mealId);
        
        const updateQuery = `UPDATE meal_data SET ${updates.join(', ')} WHERE id = ?`;
        
        db.run(updateQuery, params, function(err) {
            if (err) {
                console.error('데이터 업데이트 오류:', err);
                return res.status(500).json({ error: '데이터 업데이트 실패' });
            }
            
            // 변경 히스토리 저장
            const historyStmt = db.prepare(`
                INSERT INTO change_history (meal_data_id, field_name, old_value, new_value, changed_by)
                VALUES (?, ?, ?, ?, ?)
            `);
            
            changes.forEach(change => {
                historyStmt.run([
                    mealId,
                    change.field,
                    change.old ? change.old.toString() : null,
                    change.new ? change.new.toString() : null,
                    userId
                ]);
            });
            
            historyStmt.finalize();
            
            console.log(`✅ 급식 데이터 수정 완료: ID ${mealId}, 변경 수: ${changes.length}`);
            res.json({
                message: '데이터가 성공적으로 수정되었습니다',
                changesCount: changes.length
            });
        });
    });
});

// 새 제품 추가
app.post('/api/meals', authenticateToken, (req, res) => {
    const {
        school_id,
        inspection_date,
        meal_date,
        meal_type,
        food_item,
        unit_info,
        attribute_info,
        quantity,
        product_name,
        unit_price,
        selling_price,
        order_checked
    } = req.body;
    
    console.log(`🆕 새 제품 추가 요청: ${food_item}`);
    
    // 필수 필드 검증
    if (!school_id || !inspection_date || !meal_type || !food_item) {
        return res.status(400).json({ 
            error: '필수 필드가 누락되었습니다 (학교, 검수예정일자, 식사구분, 식품명)' 
        });
    }
    
    // total_amount 계산
    const finalQuantity = quantity || 0;
    const finalSellingPrice = selling_price || 0;
    const totalAmount = finalQuantity * finalSellingPrice;
    
    const insertQuery = `
        INSERT INTO meal_data (
            school_id, inspection_date, meal_date, meal_type, food_item,
            unit_info, attribute_info, quantity, product_name, unit_price,
            selling_price, total_amount, order_checked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    
    db.run(insertQuery, [
        school_id,
        inspection_date,
        meal_date || inspection_date,
        meal_type,
        food_item,
        unit_info || '',
        attribute_info || '',
        finalQuantity,
        product_name || '',
        unit_price || 0,
        finalSellingPrice,
        totalAmount,
        order_checked || 0
    ], function(err) {
        if (err) {
            console.error('새 제품 추가 오류:', err);
            return res.status(500).json({ error: '제품 추가 실패' });
        }
        
        console.log(`✅ 새 제품 추가 완료: ID ${this.lastID}`);
        res.json({
            id: this.lastID,
            message: '새 제품이 성공적으로 추가되었습니다'
        });
    });
});

// 변경 히스토리 조회
app.get('/api/change-history', authenticateToken, (req, res) => {
    const { limit } = req.query; // 기본값 제거, limit는 선택사항
    
    let query = `
        SELECT 
            ch.*,
            md.food_item,
            md.meal_type,
            md.inspection_date,
            s.name as school_name,
            a.name as changed_by_name
        FROM change_history ch
        JOIN meal_data md ON ch.meal_data_id = md.id
        JOIN schools s ON md.school_id = s.id
        JOIN admins a ON ch.changed_by = a.id
        ORDER BY ch.changed_at DESC
    `;
    
    // limit가 명시적으로 제공된 경우에만 적용
    const queryParams = [];
    if (limit && parseInt(limit) > 0) {
        query += ' LIMIT ?';
        queryParams.push(parseInt(limit));
    }
    
    db.all(query, queryParams, (err, history) => {
        if (err) {
            console.error('변경 히스토리 조회 오류:', err);
            return res.status(500).json({ error: '히스토리 조회 실패' });
        }
        
        res.json(history);
    });
});

// 정적 파일 라우팅
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// =================== 정산 관리 API ===================

// 정산 데이터 생성
app.post('/api/settlement/generate', authenticateToken, (req, res) => {
    const { schoolId, settlementMonth } = req.body;
    
    if (!schoolId || !settlementMonth) {
        return res.status(400).json({ error: '학교와 정산월을 선택해주세요' });
    }
    
    // 해당 학교의 해당 월 급식 데이터 조회
    const sql = `
        SELECT m.*, s.name as school_name
        FROM meal_data m 
        JOIN schools s ON m.school_id = s.id
        WHERE m.school_id = ? AND strftime('%Y-%m', m.meal_date) = ?
        AND m.quantity > 0
        ORDER BY m.meal_date, m.food_item
    `;
    
    db.all(sql, [schoolId, settlementMonth], (err, mealData) => {
        if (err) {
            console.error('급식 데이터 조회 오류:', err);
            return res.status(500).json({ error: '데이터 조회에 실패했습니다' });
        }
        
        if (mealData.length === 0) {
            return res.status(404).json({ error: '해당 기간의 급식 데이터가 없습니다' });
        }
        
        // 기존 정산 데이터에서 수정된 정보만 보존
        const existingSql = `
            SELECT meal_data_id, deposit_date, deposit_amount, cost_price, selling_price, 
                   quantity, product_name, food_item, order_checked
            FROM settlement_data 
            WHERE school_id = ? AND settlement_month = ?
        `;
        
        db.all(existingSql, [schoolId, settlementMonth], (existingErr, existingData) => {
            if (existingErr) {
                console.error('기존 정산 데이터 조회 오류:', existingErr);
                return res.status(500).json({ error: '정산 데이터 생성에 실패했습니다' });
            }
            
            // 기존 수정 정보를 맵으로 저장
            const existingInfo = {};
            existingData.forEach(item => {
                if (item.meal_data_id) {
                    existingInfo[item.meal_data_id] = {
                        deposit_date: item.deposit_date,
                        deposit_amount: item.deposit_amount,
                        cost_price: item.cost_price,
                        selling_price: item.selling_price,
                        quantity: item.quantity,
                        product_name: item.product_name,
                        food_item: item.food_item,
                        order_checked: item.order_checked
                    };
                }
            });
            
            console.log(`📊 정산 생성: 기존 데이터 ${existingData.length}개, 새 급식 데이터 ${mealData.length}개`);
            
            // 기존 정산 데이터를 완전히 삭제 (중복 방지)
            const deleteAllSql = `DELETE FROM settlement_data WHERE school_id = ? AND settlement_month = ?`;
            
            db.run(deleteAllSql, [schoolId, settlementMonth], (deleteErr) => {
                if (deleteErr) {
                    console.error('기존 정산 데이터 삭제 오류:', deleteErr);
                    return res.status(500).json({ error: '정산 데이터 생성에 실패했습니다' });
                }
                
                console.log('✅ 기존 정산 데이터 삭제 완료');
            
                // 새로운 정산 데이터 생성 (기존 수정사항 반영)
                const insertSql = `
                    INSERT INTO settlement_data 
                    (school_id, settlement_month, meal_data_id, product_name, food_item, quantity, order_checked, 
                     cost_price, selling_price, total_amount, margin, deposit_date, deposit_amount, balance, 
                     created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                `;
                
                let processedCount = 0;
                let insertedCount = 0;
                let updatedCount = 0;
                const totalItems = mealData.length;
                
                mealData.forEach((meal, index) => {
                    // 기존 수정 정보가 있으면 사용, 없으면 기본값 사용
                    const existing = existingInfo[meal.id];
                    
                    const quantity = existing?.quantity || meal.quantity;
                    const costPrice = existing?.cost_price || meal.unit_price || 0;
                    const sellingPrice = existing?.selling_price || meal.selling_price || (costPrice * 1.2);
                    const productName = existing?.product_name || meal.product_name || meal.food_item;
                    const foodItem = existing?.food_item || meal.food_item;
                    const orderChecked = existing?.order_checked || meal.order_checked || 0;
                    
                    const totalAmount = quantity * sellingPrice;
                    const margin = quantity * (sellingPrice - costPrice);
                    
                    // 기존 입금 정보 유지
                    const depositDate = existing?.deposit_date || null;
                    const depositAmount = existing?.deposit_amount || 0;
                    const balance = totalAmount - depositAmount;
                    
                    db.run(insertSql, [
                        schoolId,
                        settlementMonth,
                        meal.id,
                        productName,
                        foodItem,
                        quantity,
                        orderChecked,
                        costPrice,
                        sellingPrice,
                        totalAmount,
                        margin,
                        depositDate,
                        depositAmount,
                        balance
                    ], function(insertErr) {
                        if (insertErr) {
                            console.error('정산 데이터 생성 오류:', insertErr);
                        } else {
                            insertedCount++;
                        }
                        
                        processedCount++;
                        if (processedCount === totalItems) {
                            console.log(`✅ 정산 데이터 생성 완료: ${insertedCount}개 생성`);
                            res.json({
                                message: `정산 데이터가 새로 생성되었습니다 (총 ${insertedCount}개)`,
                                data: { 
                                    createdCount: insertedCount, 
                                    totalItems: processedCount 
                                }
                            });
                        }
                    });
                });
            });
        });
    });
});

// 학교별 정산 데이터 조회
app.get('/api/settlement/school/:schoolId/:settlementMonth', authenticateToken, (req, res) => {
    const { schoolId, settlementMonth } = req.params;
    
    const sql = `
        SELECT s.*, sc.name as school_name, m.inspection_date
        FROM settlement_data s
        JOIN schools sc ON s.school_id = sc.id
        LEFT JOIN meal_data m ON s.meal_data_id = m.id
        WHERE s.school_id = ? AND s.settlement_month = ?
        ORDER BY m.inspection_date, s.product_name
    `;
    
    db.all(sql, [schoolId, settlementMonth], (err, rows) => {
        if (err) {
            console.error('정산 데이터 조회 오류:', err);
            return res.status(500).json({ error: '정산 데이터 조회에 실패했습니다' });
        }
        
        // 합계 계산
        const totalAmount = rows.reduce((sum, row) => sum + (row.total_amount || 0), 0);
        const totalMargin = rows.reduce((sum, row) => sum + (row.margin || 0), 0);
        const totalDeposit = rows.reduce((sum, row) => sum + (row.deposit_amount || 0), 0);
        const totalBalance = totalAmount - totalDeposit;
        
        res.json({
            data: rows,
            summary: {
                totalAmount,
                totalMargin,
                totalDeposit,
                totalBalance,
                itemCount: rows.length
            }
        });
    });
});

// 전체 월별 정산 데이터 조회
app.get('/api/settlement/total/:settlementMonth', authenticateToken, (req, res) => {
    const { settlementMonth } = req.params;
    
    const sql = `
        SELECT 
            s.school_id,
            sc.name as school_name,
            SUM(s.total_amount) as total_sales,
            SUM(s.margin) as total_margin,
            COALESCE(tsd.deposit_amount, 0) as total_deposit,
            tsd.deposit_date as deposit_date,
            (SUM(s.total_amount) - COALESCE(tsd.deposit_amount, 0)) as balance
        FROM settlement_data s
        JOIN schools sc ON s.school_id = sc.id
        LEFT JOIN total_settlement_deposits tsd ON s.school_id = tsd.school_id AND s.settlement_month = tsd.settlement_month
        WHERE s.settlement_month = ?
        GROUP BY s.school_id, sc.name, tsd.deposit_amount, tsd.deposit_date
        ORDER BY sc.name
    `;
    
    db.all(sql, [settlementMonth], (err, rows) => {
        if (err) {
            console.error('전체 정산 데이터 조회 오류:', err);
            return res.status(500).json({ error: '전체 정산 데이터 조회에 실패했습니다' });
        }
        
        console.log(`📊 전체정산조회 결과 (${settlementMonth}):`, rows.map(row => ({
            school: row.school_name,
            sales: row.total_sales,
            deposit: row.total_deposit,
            deposit_date: row.deposit_date
        })));
        
        // 전체 합계 계산
        const grandTotalSales = rows.reduce((sum, row) => sum + (row.total_sales || 0), 0);
        const grandTotalMargin = rows.reduce((sum, row) => sum + (row.total_margin || 0), 0);
        const grandTotalDeposit = rows.reduce((sum, row) => sum + (row.total_deposit || 0), 0);
        const grandBalance = grandTotalSales - grandTotalDeposit;
        
        res.json({
            data: rows,
            summary: {
                grandTotalSales,
                grandTotalMargin,
                grandTotalDeposit,
                grandBalance,
                schoolCount: rows.length
            }
        });
    });
});

// 전체정산 입금내역 저장 API (먼저 정의)
app.put('/api/settlement/total-deposit', authenticateToken, (req, res) => {
    const { schoolId, settlementMonth, depositDate, depositAmount } = req.body;
    
    console.log('💰 전체정산 입금내역 저장 요청:', { schoolId, settlementMonth, depositDate, depositAmount });
    
    if (!schoolId || !settlementMonth) {
        return res.status(400).json({ error: '학교 ID와 정산월은 필수입니다' });
    }
    
    const finalDepositAmount = parseFloat(depositAmount) || 0;
    
    // INSERT OR REPLACE를 사용하여 중복 방지
    const upsertSql = `
        INSERT OR REPLACE INTO total_settlement_deposits 
        (school_id, settlement_month, deposit_date, deposit_amount, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    `;
    
    db.run(upsertSql, [schoolId, settlementMonth, depositDate, finalDepositAmount], function(err) {
        if (err) {
            console.error('전체정산 입금내역 저장 오류:', err);
            return res.status(500).json({ error: '입금내역 저장에 실패했습니다' });
        }
        
        console.log(`✅ 전체정산 입금내역 저장 완료: 학교ID ${schoolId}, ${settlementMonth}, 입금액: ${finalDepositAmount}`);
        
        // 저장 후 해당 학교의 총 판매액 조회하여 잔액 계산
        const totalSalesSql = `
            SELECT SUM(total_amount) as total_sales
            FROM settlement_data 
            WHERE school_id = ? AND settlement_month = ?
        `;
        
        db.get(totalSalesSql, [schoolId, settlementMonth], (salesErr, salesResult) => {
            if (salesErr) {
                console.error('총 판매액 조회 오류:', salesErr);
                return res.status(500).json({ error: '총 판매액 조회에 실패했습니다' });
            }
            
            const totalSales = salesResult?.total_sales || 0;
            const balance = totalSales - finalDepositAmount;
            
            console.log(`📊 계산된 잔액: 총판매액 ${totalSales} - 입금액 ${finalDepositAmount} = 잔액 ${balance}`);
            
            res.json({
                message: '입금내역이 성공적으로 저장되었습니다',
                data: {
                    totalSales: totalSales,
                    totalDeposit: finalDepositAmount,
                    balance: balance
                }
            });
        });
    });
});

// 정산 데이터 수정
app.put('/api/settlement/:id', authenticateToken, (req, res) => {
    const { id } = req.params;
    const { food_item, product_name, quantity, order_checked, cost_price, selling_price, deposit_date, deposit_amount } = req.body;
    
    console.log(`🔄 정산 데이터 수정 요청: ID ${id}`, req.body);
    
    // 현재 데이터 조회
    db.get('SELECT * FROM settlement_data WHERE id = ?', [id], (err, row) => {
        if (err || !row) {
            console.error('정산 데이터 조회 오류:', err);
            return res.status(404).json({ error: '정산 데이터를 찾을 수 없습니다' });
        }
        
        const newFoodItem = food_item !== undefined ? food_item : row.food_item;
        const newProductName = product_name !== undefined ? product_name : row.product_name;
        const newQuantity = quantity !== undefined ? parseFloat(quantity) : row.quantity;
        const newOrderChecked = order_checked !== undefined ? order_checked : row.order_checked;
        const newCostPrice = cost_price !== undefined ? parseFloat(cost_price) : row.cost_price;
        const newSellingPrice = selling_price !== undefined ? parseFloat(selling_price) : row.selling_price;
        const newDepositDate = deposit_date !== undefined ? deposit_date : row.deposit_date;
        const newDepositAmount = deposit_amount !== undefined ? parseFloat(deposit_amount) : row.deposit_amount;
        
        const totalAmount = newQuantity * newSellingPrice;
        const margin = newQuantity * (newSellingPrice - newCostPrice);
        const balance = totalAmount - newDepositAmount;
        
        const updateSql = `
            UPDATE settlement_data 
            SET food_item = ?, product_name = ?, quantity = ?, order_checked = ?, cost_price = ?, selling_price = ?, 
                total_amount = ?, margin = ?, deposit_date = ?, deposit_amount = ?, balance = ?, 
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        
        db.run(updateSql, [
            newFoodItem, newProductName, newQuantity, newOrderChecked, newCostPrice, newSellingPrice, 
            totalAmount, margin, newDepositDate, newDepositAmount, balance, id
        ], function(updateErr) {
            if (updateErr) {
                console.error('정산 데이터 수정 오류:', updateErr);
                return res.status(500).json({ error: '정산 데이터 수정에 실패했습니다' });
            }
            
            console.log(`✅ 정산 데이터 수정 완료: ID ${id}`);
            
            // 원본 meal_data도 업데이트 (달력에 반영되도록)
            if (row.meal_data_id) {
                const mealUpdateSql = `
                    UPDATE meal_data 
                    SET food_item = ?, product_name = ?, quantity = ?, order_checked = ?, unit_price = ?, selling_price = ?, total_amount = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `;
                
                db.run(mealUpdateSql, [
                    newFoodItem, newProductName, newQuantity, newOrderChecked, newCostPrice, newSellingPrice, totalAmount, row.meal_data_id
                ], (mealUpdateErr) => {
                    if (mealUpdateErr) {
                        console.error('원본 급식 데이터 업데이트 오류:', mealUpdateErr);
                    } else {
                        console.log(`✅ 원본 급식 데이터도 업데이트 완료: meal_data_id ${row.meal_data_id}`);
                    }
                });
            }
            
            res.json({ 
                message: '정산 데이터가 성공적으로 수정되었습니다',
                data: { 
                    id: id,
                    totalAmount: totalAmount, 
                    margin: margin, 
                    balance: balance 
                }
            });
        });
    });
});

// 정산 총계 정보 저장 (개별 항목이 아닌 전체 총계만 저장)
app.put('/api/settlement/summary', authenticateToken, (req, res) => {
    const { schoolId, settlementMonth, depositDate, depositAmount } = req.body;
    
    console.log('📊 총계 정보 저장 요청:', { schoolId, settlementMonth, depositDate, depositAmount });
    
    if (!schoolId || !settlementMonth) {
        return res.status(400).json({ error: '학교 ID와 정산월은 필수입니다' });
    }
    
    // 먼저 현재 데이터의 총계를 계산
    const selectSql = `
        SELECT SUM(total_amount) as totalSales, SUM(margin) as totalMargin
        FROM settlement_data 
        WHERE school_id = ? AND settlement_month = ?
    `;
    
    db.get(selectSql, [schoolId, settlementMonth], (err, totals) => {
        if (err) {
            console.error('정산 총계 조회 오류:', err);
            return res.status(500).json({ error: '정산 총계 조회에 실패했습니다' });
        }
        
        const finalDepositAmount = parseFloat(depositAmount) || 0;
        const totalBalance = (totals.totalSales || 0) - finalDepositAmount;
        
        // 학교별 총계 정보 저장 (첫 번째 항목에만 입금액 적용, 나머지는 입금일만)
        // 먼저 모든 항목의 입금일 업데이트
        const updateDateSql = `
            UPDATE settlement_data 
            SET deposit_date = ?, deposit_amount = 0, balance = total_amount, updated_at = CURRENT_TIMESTAMP
            WHERE school_id = ? AND settlement_month = ?
        `;
        
        db.run(updateDateSql, [depositDate, schoolId, settlementMonth], function(dateErr) {
            if (dateErr) {
                console.error('입금일 업데이트 오류:', dateErr);
                return res.status(500).json({ error: '입금일 업데이트에 실패했습니다' });
            }
            
            // 첫 번째 항목에만 전체 입금액 적용
            const updateFirstSql = `
                UPDATE settlement_data 
                SET deposit_amount = ?, balance = total_amount - ?, updated_at = CURRENT_TIMESTAMP
                WHERE school_id = ? AND settlement_month = ? AND id = (
                    SELECT MIN(id) FROM settlement_data 
                    WHERE school_id = ? AND settlement_month = ?
                )
            `;
            
            db.run(updateFirstSql, [finalDepositAmount, finalDepositAmount, schoolId, settlementMonth, schoolId, settlementMonth], function(updateErr) {
                if (updateErr) {
                    console.error('총계 정보 업데이트 오류:', updateErr);
                    return res.status(500).json({ error: '총계 정보 업데이트에 실패했습니다' });
                }
                
                console.log(`✅ 총계 정보 저장 완료: 학교ID ${schoolId}, ${settlementMonth}, 입금액: ${finalDepositAmount}`);
                console.log(`📊 영향받은 행 수: 입금일 설정 ${dateErr || 0}행, 입금액 설정 ${this.changes}행`);
                
                // 저장 후 검증을 위해 데이터 다시 조회
                const verifySQL = `
                    SELECT COUNT(*) as total_rows, SUM(deposit_amount) as total_deposit
                    FROM settlement_data 
                    WHERE school_id = ? AND settlement_month = ?
                `;
                
                db.get(verifySQL, [schoolId, settlementMonth], (verifyErr, verifyResult) => {
                    if (verifyErr) {
                        console.error('저장 검증 오류:', verifyErr);
                    } else {
                        console.log(`🔍 저장 검증 결과: 총 ${verifyResult.total_rows}행, 입금액 합계: ${verifyResult.total_deposit}`);
                    }
                });
                
                res.json({ 
                    message: '총계 정보가 성공적으로 저장되었습니다',
                    data: {
                        totalSales: totals.totalSales || 0,
                        totalMargin: totals.totalMargin || 0,
                        totalDeposit: finalDepositAmount,
                        totalBalance: totalBalance
                    }
                });
            });
        });
    });
});

// 개별 정산 항목 입금 정보 저장 (새로운 API)
app.put('/api/settlement/:id/deposit', authenticateToken, (req, res) => {
    const { id } = req.params;
    const { depositDate, depositAmount } = req.body;
    
    console.log(`💰 개별 입금 정보 저장: ID ${id}`, { depositDate, depositAmount });
    
    db.get('SELECT * FROM settlement_data WHERE id = ?', [id], (err, row) => {
        if (err || !row) {
            return res.status(404).json({ error: '정산 데이터를 찾을 수 없습니다' });
        }
        
        const newDepositAmount = depositAmount !== undefined ? parseFloat(depositAmount) : row.deposit_amount;
        const balance = row.total_amount - newDepositAmount;
        
        const updateSql = `
            UPDATE settlement_data 
            SET deposit_date = ?, deposit_amount = ?, balance = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        
        db.run(updateSql, [depositDate, newDepositAmount, balance, id], function(updateErr) {
            if (updateErr) {
                console.error('개별 입금 정보 저장 오류:', updateErr);
                return res.status(500).json({ error: '입금 정보 저장에 실패했습니다' });
            }
            
            console.log(`✅ 개별 입금 정보 저장 완료: ID ${id}`);
            
            res.json({ 
                message: '입금 정보가 성공적으로 저장되었습니다',
                data: { balance: balance }
            });
        });
    });
});

// 기존 정산 총계 정보 저장 (비례 분배 방식 - 사용 안함)
app.put('/api/settlement/summary_old', authenticateToken, (req, res) => {
    const { schoolId, settlementMonth, depositDate, depositAmount } = req.body;
    
    if (!schoolId || !settlementMonth) {
        return res.status(400).json({ error: '학교 ID와 정산월은 필수입니다' });
    }
    
    // 해당 학교의 정산 데이터에 총 입금 정보를 분배하여 업데이트
    const selectSql = `
        SELECT id, total_amount 
        FROM settlement_data 
        WHERE school_id = ? AND settlement_month = ?
        ORDER BY id
    `;
    
    db.all(selectSql, [schoolId, settlementMonth], (err, rows) => {
        if (err) {
            console.error('정산 데이터 조회 오류:', err);
            return res.status(500).json({ error: '정산 데이터 조회에 실패했습니다' });
        }
        
        if (rows.length === 0) {
            return res.status(404).json({ error: '해당 정산 데이터를 찾을 수 없습니다' });
        }
        
        const totalSales = rows.reduce((sum, row) => sum + row.total_amount, 0);
        let remainingDeposit = parseFloat(depositAmount) || 0;
        let updatedCount = 0;
        
        // 각 항목에 비례하여 입금액 분배
        rows.forEach((row, index) => {
            const proportion = totalSales > 0 ? row.total_amount / totalSales : 1 / rows.length;
            const itemDeposit = index === rows.length - 1 ? remainingDeposit : Math.round(depositAmount * proportion);
            remainingDeposit -= itemDeposit;
            
            const balance = row.total_amount - itemDeposit;
            
            const updateSql = `
                UPDATE settlement_data 
                SET deposit_date = ?, deposit_amount = ?, balance = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `;
            
            db.run(updateSql, [depositDate, itemDeposit, balance, row.id], function(updateErr) {
                if (updateErr) {
                    console.error('정산 총계 정보 업데이트 오류:', updateErr);
                } else {
                    updatedCount++;
                    if (updatedCount === rows.length) {
                        console.log(`✅ 정산 총계 정보 업데이트 완료: 학교ID ${schoolId}, ${settlementMonth}`);
                        res.json({ 
                            message: '정산 총계 정보가 성공적으로 저장되었습니다',
                            updatedItems: updatedCount
                        });
                    }
                }
            });
        });
    });
});

// 엑셀 내보내기 (헤더와 쿼리 파라미터 토큰 모두 지원)
app.get('/api/settlement/export/:schoolId/:settlementMonth', (req, res) => {
    // 토큰 검증 (헤더 우선, 쿼리 파라미터 fallback)
    const authHeader = req.headers['authorization'];
    const headerToken = authHeader && authHeader.split(' ')[1];
    const queryToken = req.query.token;
    const token = headerToken || queryToken;

    if (!token) {
        return res.status(401).json({ error: '로그인이 필요합니다' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: '유효하지 않은 토큰입니다' });
        }
        req.user = user;
        
        // 실제 엑셀 생성 로직
        const { schoolId, settlementMonth } = req.params;
        
        const sql = `
            SELECT 
                s.product_name as '제품명',
                s.quantity as '수량',
                s.cost_price as '원가',
                s.selling_price as '판매가',
                s.total_amount as '합계',
                s.margin as '마진',
                s.deposit_date as '입금일',
                s.deposit_amount as '입금금액',
                s.balance as '잔액',
                sc.name as '학교명'
            FROM settlement_data s
            JOIN schools sc ON s.school_id = sc.id
            WHERE s.school_id = ? AND s.settlement_month = ?
            ORDER BY s.product_name
        `;
        
        db.all(sql, [schoolId, settlementMonth], (err, rows) => {
            if (err) {
                console.error('엑셀 내보내기 데이터 조회 오류:', err);
                return res.status(500).json({ error: '데이터 조회에 실패했습니다' });
            }
            
            if (rows.length === 0) {
                return res.status(404).json({ error: '내보낼 데이터가 없습니다' });
            }
            
            try {
                const schoolName = rows[0]['학교명'];
                const workbook = XLSX.utils.book_new();
                const worksheet = XLSX.utils.json_to_sheet(rows);
                
                // 컬럼 너비 설정
                const colWidths = [
                    { wch: 20 }, // 제품명
                    { wch: 8 },  // 수량
                    { wch: 10 }, // 원가
                    { wch: 10 }, // 판매가
                    { wch: 12 }, // 합계
                    { wch: 12 }, // 마진
                    { wch: 12 }, // 입금일
                    { wch: 12 }, // 입금금액
                    { wch: 12 }  // 잔액
                ];
                worksheet['!cols'] = colWidths;
                
                XLSX.utils.book_append_sheet(workbook, worksheet, '정산데이터');
                
                const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
                
                res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(schoolName + '_' + settlementMonth + '_정산.xlsx')}`);
                res.send(buffer);
                
            } catch (excelErr) {
                console.error('엑셀 생성 오류:', excelErr);
                res.status(500).json({ error: '엑셀 파일 생성에 실패했습니다' });
            }
        });
    });
});


// 전체 정산 엑셀 내보내기 (헤더와 쿼리 파라미터 토큰 모두 지원)
app.get('/api/settlement/export-total/:settlementMonth', (req, res) => {
    // 토큰 검증 (헤더 우선, 쿼리 파라미터 fallback)
    const authHeader = req.headers['authorization'];
    const headerToken = authHeader && authHeader.split(' ')[1];
    const queryToken = req.query.token;
    const token = headerToken || queryToken;

    if (!token) {
        return res.status(401).json({ error: '로그인이 필요합니다' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: '유효하지 않은 토큰입니다' });
        }
        req.user = user;
        
        // 실제 엑셀 생성 로직
        const { settlementMonth } = req.params;
        
        const sql = `
            SELECT 
                sc.name as '학교명',
                SUM(s.total_amount) as '총판매액',
                SUM(s.margin) as '총마진',
                tsd.deposit_date as '입금일',
                COALESCE(tsd.deposit_amount, 0) as '입금액',
                (SUM(s.total_amount) - COALESCE(tsd.deposit_amount, 0)) as '잔액'
            FROM settlement_data s
            JOIN schools sc ON s.school_id = sc.id
            LEFT JOIN total_settlement_deposits tsd ON s.school_id = tsd.school_id AND s.settlement_month = tsd.settlement_month
            WHERE s.settlement_month = ?
            GROUP BY s.school_id, sc.name, tsd.deposit_date, tsd.deposit_amount
            ORDER BY sc.name
        `;
        
        db.all(sql, [settlementMonth], (err, rows) => {
            if (err) {
                console.error('전체 정산 엑셀 내보내기 데이터 조회 오류:', err);
                return res.status(500).json({ error: '데이터 조회에 실패했습니다' });
            }
            
            if (rows.length === 0) {
                return res.status(404).json({ error: '내보낼 데이터가 없습니다' });
            }
            
            console.log(`📊 전체정산 엑셀 내보내기 데이터 (${settlementMonth}):`, rows.map(row => ({
                school: row['학교명'],
                sales: row['총판매액'],
                deposit: row['입금액']
            })));
            
            try {
                const workbook = XLSX.utils.book_new();
                const worksheet = XLSX.utils.json_to_sheet(rows);
                
                const colWidths = [
                    { wch: 20 }, // 학교명
                    { wch: 15 }, // 총판매액
                    { wch: 15 }, // 총마진
                    { wch: 12 }, // 입금일
                    { wch: 12 }, // 입금액
                    { wch: 12 }  // 잔액
                ];
                worksheet['!cols'] = colWidths;
                
                XLSX.utils.book_append_sheet(workbook, worksheet, '전체정산');
                
                const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
                
                res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('전체정산_' + settlementMonth + '.xlsx')}`);
                res.send(buffer);
                
            } catch (excelErr) {
                console.error('엑셀 생성 오류:', excelErr);
                res.status(500).json({ error: '엑셀 파일 생성에 실패했습니다' });
            }
        });
    });
});

// =================== 새 API 엔드포인트 ===================

// 발주 데이터 조회 API
app.get('/api/orders', authenticateToken, (req, res) => {
    const { year, month, day } = req.query;
    
    console.log('🔍 발주 데이터 조회 요청:', { year, month, day });
    
    if (!year || !month || !day) {
        return res.status(400).json({ error: '년, 월, 일을 모두 선택해주세요' });
    }
    
    const selectedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    
    // 날짜별 제품실명별 수량 집계 쿼리
    let query = `
        SELECT 
            COALESCE(md.product_name, md.food_item) as product_name,
            SUM(md.quantity) as total_quantity,
            md.unit_info,
            AVG(md.unit_price) as avg_unit_price,
            AVG(md.selling_price) as avg_selling_price,
            (SUM(md.quantity) * AVG(md.selling_price)) as total_amount,
            COUNT(DISTINCT s.name) as school_count,
            GROUP_CONCAT(DISTINCT s.name) as school_names
        FROM meal_data md
        LEFT JOIN schools s ON md.school_id = s.id
        WHERE md.inspection_date = ? AND md.quantity > 0
        GROUP BY COALESCE(md.product_name, md.food_item), md.unit_info
        ORDER BY product_name
    `;
    
    console.log('📊 발주 집계 쿼리:', query);
    console.log('📊 발주 집계 날짜:', selectedDate);
    
    db.all(query, [selectedDate], (err, rows) => {
        if (err) {
            console.error('❌ 발주 데이터 조회 오류:', err);
            res.status(500).json({ error: '발주 데이터 조회 중 오류가 발생했습니다' });
            return;
        }
        
        console.log('✅ 발주 데이터 조회 완료:', rows.length, '개 제품');
        res.json(rows);
    });
});

// 발주 데이터 엑셀 내보내기 API
app.get('/api/orders/export', authenticateToken, (req, res) => {
    const { year, month, day } = req.query;
    
    console.log('📊 발주 엑셀 내보내기 요청:', { year, month, day });
    
    if (!year || !month || !day) {
        return res.status(400).json({ error: '년, 월, 일을 모두 선택해주세요' });
    }
    
    const selectedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    
    // 날짜별 제품실명별 수량 집계 쿼리
    let query = `
        SELECT 
            COALESCE(md.product_name, md.food_item) as product_name,
            SUM(md.quantity) as total_quantity,
            md.unit_info,
            AVG(md.unit_price) as avg_unit_price,
            AVG(md.selling_price) as avg_selling_price,
            (SUM(md.quantity) * AVG(md.selling_price)) as total_amount,
            COUNT(DISTINCT s.name) as school_count,
            GROUP_CONCAT(DISTINCT s.name) as school_names
        FROM meal_data md
        LEFT JOIN schools s ON md.school_id = s.id
        WHERE md.inspection_date = ? AND md.quantity > 0
        GROUP BY COALESCE(md.product_name, md.food_item), md.unit_info
        ORDER BY product_name
    `;
    
    db.all(query, [selectedDate], (err, rows) => {
        if (err) {
            console.error('❌ 발주 엑셀 데이터 조회 오류:', err);
            res.status(500).json({ error: '발주 데이터 조회 중 오류가 발생했습니다' });
            return;
        }
        
        try {
            const XLSX = require('xlsx');
            const workbook = XLSX.utils.book_new();
            
            // 헤더
            const headers = [
                '날짜', '제품실명', '규격', '총수량', '평균원가', '평균판매가', '총합계', '학교수', '학교명'
            ];
            
            // 데이터 변환
            const excelData = [headers];
            rows.forEach(row => {
                excelData.push([
                    selectedDate,
                    row.product_name || '',
                    row.unit_info || '',
                    row.total_quantity || 0,
                    Math.round((row.avg_unit_price || 0) * 100) / 100,
                    Math.round((row.avg_selling_price || 0) * 100) / 100,
                    Math.round((row.total_amount || 0) * 100) / 100,
                    row.school_count || 0,
                    row.school_names || ''
                ]);
            });
            
            const worksheet = XLSX.utils.aoa_to_sheet(excelData);
            
            // 컬럼 너비 설정
            const colWidths = [
                { wch: 12 }, // 날짜
                { wch: 30 }, // 제품실명
                { wch: 15 }, // 규격
                { wch: 10 }, // 총수량
                { wch: 12 }, // 평균원가
                { wch: 12 }, // 평균판매가
                { wch: 15 }, // 총합계
                { wch: 10 }, // 학교수
                { wch: 40 }  // 학교명
            ];
            worksheet['!cols'] = colWidths;
            
            XLSX.utils.book_append_sheet(workbook, worksheet, '발주집계');
            
            const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
            
            const fileName = `발주집계_${year}년${month}월${day}일.xlsx`;
            
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
            res.send(buffer);
            
        } catch (excelErr) {
            console.error('엑셀 생성 오류:', excelErr);
            res.status(500).json({ error: '엑셀 파일 생성에 실패했습니다' });
        }
    });
});

// 거래명세표 엑셀 내보내기 API
app.get('/api/transaction-statement/export', authenticateToken, (req, res) => {
    const { schoolName, date } = req.query;
    
    console.log('📋 거래명세표 엑셀 내보내기 요청:', { schoolName, date });
    
    const query = `
        SELECT 
            md.*,
            s.name as school_name
        FROM meal_data md
        LEFT JOIN schools s ON md.school_id = s.id
        WHERE s.name = ? AND md.inspection_date = ? AND md.quantity > 0
        ORDER BY md.meal_type, md.food_item
    `;
    
    db.all(query, [schoolName, date], (err, rows) => {
        if (err) {
            console.error('❌ 거래명세표 데이터 조회 오류:', err);
            res.status(500).json({ error: '거래명세표 데이터 조회 중 오류가 발생했습니다' });
            return;
        }
        
        try {
            const XLSX = require('xlsx');
            const workbook = XLSX.utils.book_new();
            
            // 오늘 날짜
            const today = new Date();
            const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
            
            // 헤더 정보
            const headerInfo = [
                ['거래명세표'],
                [`출력일자: ${todayStr}`],
                [''],
                ['공급자 정보'],
                ['사업자번호: 402-17-63529'],
                ['상호명: 급식우유학교특판'],
                ['대표자: 신경철'],
                ['연락처: 063-223-3309, 010-3019-3309'],
                ['팩스: 063-228-3308'],
                [''],
                [`공급받는 자: ${schoolName}`],
                [`거래일자: ${date}`],
                [''],
                ['월', '일', '품목', '규격', '제품실명', '수량', '판매가', '합계']
            ];
            
            // 데이터 추가
            let totalAmount = 0;
            const month = parseInt(date.split('-')[1]);
            const day = parseInt(date.split('-')[2]);
            
            rows.forEach(row => {
                const quantity = row.quantity || 0;
                const sellingPrice = row.selling_price || 0;
                const subtotal = quantity * sellingPrice;
                totalAmount += subtotal;
                
                headerInfo.push([
                    `${month}월`,
                    `${day}일`,
                    row.food_item || '',
                    row.unit_info || '',
                    row.product_name || row.food_item || '',
                    quantity,
                    sellingPrice,
                    subtotal
                ]);
            });
            
            // 합계 추가
            headerInfo.push(['', '', '', '', '', '', '총 합계', totalAmount]);
            
            const worksheet = XLSX.utils.aoa_to_sheet(headerInfo);
            
            // 컬럼 너비 설정
            const colWidths = [
                { wch: 8 },  // 월
                { wch: 8 },  // 일
                { wch: 30 }, // 품목
                { wch: 15 }, // 규격
                { wch: 30 }, // 제품실명
                { wch: 10 }, // 수량
                { wch: 12 }, // 판매가
                { wch: 15 }  // 합계
            ];
            worksheet['!cols'] = colWidths;
            
            XLSX.utils.book_append_sheet(workbook, worksheet, '거래명세표');
            
            const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
            
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`거래명세표_${schoolName}_${date}.xlsx`)}`);
            res.send(buffer);
            
        } catch (excelErr) {
            console.error('엑셀 생성 오류:', excelErr);
            res.status(500).json({ error: '엑셀 파일 생성에 실패했습니다' });
        }
    });
});

// =================== 데이터 관리 API ===================

// 업로드 내역 조회
app.get('/api/data-uploads', authenticateToken, (req, res) => {
    const { schoolId, date } = req.query;
    
    let query = `
        SELECT 
            uh.*, 
            s.name as school_name
        FROM upload_history uh
        LEFT JOIN schools s ON uh.school_id = s.id
        WHERE 1=1
    `;
    const params = [];
    
    if (schoolId) {
        query += ' AND uh.school_id = ?';
        params.push(schoolId);
    }
    
    if (date) {
        query += ' AND DATE(uh.created_at) = ?';
        params.push(date);
    }
    
    query += ' ORDER BY uh.created_at DESC';
    
    db.all(query, params, (err, uploads) => {
        if (err) {
            console.error('업로드 내역 조회 오류:', err);
            return res.status(500).json({ error: '업로드 내역 조회 실패' });
        }
        
        console.log(`✅ 업로드 내역 조회 완료: ${uploads.length}건`);
        res.json(uploads);
    });
});

// 업로드 데이터 삭제
app.delete('/api/data-uploads/delete', authenticateToken, (req, res) => {
    const { schoolId, uploadTime } = req.body;
    
    console.log(`🗑️ 업로드 데이터 삭제 요청: 학교ID ${schoolId}, 시간 ${uploadTime}`);
    
    if (!schoolId || !uploadTime) {
        return res.status(400).json({ error: '학교ID와 업로드 시간이 필요합니다' });
    }
    
    // 업로드 히스토리에서 정확한 정보를 찾기
    console.log(`🔍 히스토리 검색 - 학교ID: ${schoolId}, 업로드 시간: ${uploadTime}`);
    
    db.get(`
        SELECT id, created_at, upload_timestamp, original_filename FROM upload_history 
        WHERE school_id = ? AND upload_timestamp = ?
    `, [schoolId, uploadTime], (findErr, historyRecord) => {
        if (findErr) {
            console.error('업로드 히스토리 조회 오류:', findErr);
            return res.status(500).json({ error: '업로드 히스토리 조회 실패' });
        }
        
        if (!historyRecord) {
            console.log(`❌ 해당 업로드 히스토리를 찾을 수 없음 - 학교ID: ${schoolId}, 시간: ${uploadTime}`);
            return res.status(404).json({ error: '해당 업로드 기록을 찾을 수 없습니다' });
        }
        
        const actualUploadTime = historyRecord.created_at;
        console.log(`📅 매칭된 히스토리 - ID: ${historyRecord.id}, 실제 업로드 시간: ${actualUploadTime}, 파일: ${historyRecord.original_filename}`);
        
        // 트랜잭션으로 처리
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            
            // 1. 시간 변환 문제 해결 - SQLite는 로컬 시간으로 저장하므로 직접 문자열 비교
            // actualUploadTime이 "2025-08-08 12:33:46" 형태이므로 LIKE 패턴 사용
            const uploadTimePrefix = actualUploadTime.substring(0, 16); // "2025-08-08 12:33"
            
            console.log(`🔍 삭제 조건: created_at LIKE '${uploadTimePrefix}%'`);
            
            // 먼저 삭제될 데이터 확인
            db.all(`
                SELECT COUNT(*) as count FROM meal_data 
                WHERE school_id = ? AND created_at LIKE ?
            `, [schoolId, `${uploadTimePrefix}%`], (countErr, countResult) => {
                if (countErr) {
                    console.error('데이터 개수 확인 오류:', countErr);
                } else {
                    console.log(`📊 삭제 예정 meal_data: ${countResult[0]?.count || 0}개`);
                }
                
                // 1. change_history 먼저 삭제 (meal_data 삭제 전)
                db.run(`
                    DELETE FROM change_history 
                    WHERE meal_data_id IN (
                        SELECT id FROM meal_data 
                        WHERE school_id = ? AND created_at LIKE ?
                    )
                `, [schoolId, `${uploadTimePrefix}%`], function(changeErr) {
                    if (changeErr) {
                        console.error('변경 히스토리 삭제 오류:', changeErr);
                        // 히스토리는 실패해도 계속 진행
                    }
                    console.log(`✅ 변경 히스토리 삭제됨: ${this.changes}개`);
                    
                    // 2. meal_data 삭제
                    db.run(`
                        DELETE FROM meal_data 
                        WHERE school_id = ? AND created_at LIKE ?
                    `, [schoolId, `${uploadTimePrefix}%`], function(mealErr) {
                        if (mealErr) {
                            console.error('급식 데이터 삭제 오류:', mealErr);
                            db.run('ROLLBACK');
                            return res.status(500).json({ error: '급식 데이터 삭제 실패' });
                        }
                        
                        console.log(`✅ 급식 데이터 삭제됨: ${this.changes}개`);
                        const deletedMealCount = this.changes;
                        
                        // 3. settlement_data 삭제
                        db.run(`
                            DELETE FROM settlement_data 
                            WHERE school_id = ? AND created_at LIKE ?
                        `, [schoolId, `${uploadTimePrefix}%`], function(settlementErr) {
                            if (settlementErr) {
                                console.error('정산 데이터 삭제 오류:', settlementErr);
                                // 정산 데이터는 실패해도 계속 진행
                            }
                            
                            console.log(`✅ 정산 데이터 삭제됨: ${this.changes}개`);
                            
                            // 4. 업로드 히스토리 삭제
                            db.run(`
                                DELETE FROM upload_history 
                                WHERE school_id = ? AND upload_timestamp = ?
                            `, [schoolId, uploadTime], function(historyErr) {
                                if (historyErr) {
                                    console.error('업로드 히스토리 삭제 오류:', historyErr);
                                    db.run('ROLLBACK');
                                    return res.status(500).json({ error: '업로드 히스토리 삭제 실패' });
                                }
                                
                                db.run('COMMIT');
                                console.log(`✅ 업로드 데이터 삭제 완료: 학교ID ${schoolId}, 급식데이터 ${deletedMealCount}개 삭제`);
                                
                                res.json({
                                    success: true,
                                    message: `업로드 데이터가 성공적으로 삭제되었습니다`,
                                    deletedCount: deletedMealCount
                                });
                            });
                        });
                    });
                });
            });
        });
    });
});

// =================== 백업 관리 API ===================

// 백업 파일 목록 조회 (데이터 정보 포함)
app.get('/api/backups', authenticateToken, (req, res) => {
    const fs = require('fs');
    const path = require('path');
    
    try {
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }
        
        const files = fs.readdirSync(backupDir)
            .filter(file => file.endsWith('.db') || file.endsWith('.xlsx'))
            .map(file => {
                const filePath = path.join(backupDir, file);
                const stats = fs.statSync(filePath);
                return {
                    filename: file,
                    size: stats.size,
                    created: stats.birthtime,
                    formatted_size: formatFileSize(stats.size),
                    type: file.endsWith('.db') ? 'database' : 'excel',
                    path: filePath
                };
            })
            .sort((a, b) => new Date(b.created) - new Date(a.created));
        
        // .db 파일들에 대해 데이터 정보 추가
        let processedCount = 0;
        const dbFiles = files.filter(f => f.type === 'database');
        
        if (dbFiles.length === 0) {
            return res.json(files);
        }
        
        dbFiles.forEach((fileInfo) => {
            getBackupDataInfo(fileInfo.path, (dataInfo) => {
                fileInfo.dataInfo = dataInfo;
                processedCount++;
                
                if (processedCount === dbFiles.length) {
                    res.json(files);
                }
            });
        });
        
    } catch (error) {
        console.error('백업 파일 목록 조회 오류:', error);
        res.status(500).json({ error: '백업 파일 목록 조회 실패' });
    }
});

// 백업 파일 데이터 정보 조회 함수
function getBackupDataInfo(backupPath, callback) {
    const dataInfo = {
        schools: 0,
        meal_data: 0,
        upload_history: 0,
        settlement_data: 0,
        admins: 0,
        status: 'unknown'
    };
    
    if (!fs.existsSync(backupPath)) {
        dataInfo.status = 'file_not_found';
        callback(dataInfo);
        return;
    }
    
    const backupDb = new sqlite3.Database(backupPath, sqlite3.OPEN_READONLY, (err) => {
        if (err) {
            console.error('백업 파일 정보 조회 오류:', err);
            dataInfo.status = 'connection_failed';
            callback(dataInfo);
            return;
        }
        
        const tables = ['schools', 'meal_data', 'upload_history', 'settlement_data', 'admins'];
        let completed = 0;
        
        tables.forEach(tableName => {
            backupDb.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (countErr, row) => {
                if (!countErr && row) {
                    dataInfo[tableName] = row.count;
                }
                
                completed++;
                if (completed === tables.length) {
                    // 상태 결정
                    if (dataInfo.schools > 0 && dataInfo.meal_data > 0) {
                        dataInfo.status = 'complete'; // 완전한 백업
                    } else if (dataInfo.schools > 0) {
                        dataInfo.status = 'partial'; // 부분 백업 (학교만 있음)
                    } else {
                        dataInfo.status = 'empty'; // 빈 백업
                    }
                    
                    // 총 데이터 개수
                    dataInfo.totalRecords = Object.keys(dataInfo)
                        .filter(key => typeof dataInfo[key] === 'number')
                        .reduce((sum, key) => sum + dataInfo[key], 0);
                    
                    backupDb.close();
                    callback(dataInfo);
                }
            });
        });
    });
}

// 수동 백업 실행 - 수정된 버전 (비동기 처리)
app.post('/api/backup/manual', authenticateToken, async (req, res) => {
    try {
        console.log('🔄 수동 백업 시작:', req.user?.username);
        
        const currentTime = new Date();
        const timestamp = currentTime.toISOString().replace(/[:.]/g, '-');
        const dbBackupName = `manual_backup_${timestamp}.db`;
        const dbBackupPath = path.join(backupDir, dbBackupName);
        
        // 1. 데이터베이스 파일 백업 (먼저 실행)
        const fs = require('fs');
        fs.copyFileSync(dbPath, dbBackupPath);
        console.log('✅ 데이터베이스 백업 완료:', dbBackupName);
        
        // 2. Excel 백업 (비동기 처리)
        try {
            await performAutoBackup();
            console.log('✅ Excel 백업 완료');
        } catch (excelError) {
            console.error('⚠️ Excel 백업 실패 (DB 백업은 성공):', excelError);
        }
        
        // 백업 히스토리 기록
        const historyQuery = `
            INSERT INTO backup_history (backup_type, file_path, status, created_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        `;
        
        db.run(historyQuery, ['manual', dbBackupName, 'success'], (historyErr) => {
            if (historyErr) {
                console.error('⚠️ 백업 히스토리 기록 실패:', historyErr);
            }
        });
        
        res.json({ 
            success: true,
            message: '수동 백업이 완료되었습니다.',
            files: {
                excel: `school_meal_backup_${currentTime.toISOString().split('T')[0]}.xlsx`,
                database: dbBackupName
            },
            timestamp: currentTime.toISOString()
        });
        
    } catch (error) {
        console.error('❌ 수동 백업 실행 오류:', error);
        res.status(500).json({ 
            success: false,
            error: '수동 백업 실행 실패: ' + error.message 
        });
    }
});

// 백업 파일 다운로드
app.get('/api/backup/download/:filename', authenticateToken, (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(backupDir, filename);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: '백업 파일을 찾을 수 없습니다.' });
    }
    
    res.download(filePath, filename, (err) => {
        if (err) {
            console.error('백업 파일 다운로드 오류:', err);
            res.status(500).json({ error: '백업 파일 다운로드 실패' });
        }
    });
});

// 백업 파일 삭제
app.delete('/api/backup/delete', authenticateToken, (req, res) => {
    const { filename } = req.body;
    const filePath = path.join(backupDir, filename);
    
    if (!filename) {
        return res.status(400).json({ error: '삭제할 파일명을 제공해주세요.' });
    }
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: '백업 파일을 찾을 수 없습니다.' });
    }
    
    try {
        fs.unlinkSync(filePath);
        res.json({ message: '백업 파일이 삭제되었습니다.' });
    } catch (error) {
        console.error('백업 파일 삭제 오류:', error);
        res.status(500).json({ error: '백업 파일 삭제 실패' });
    }
});

// 파일 크기 포맷팅 함수
function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// 백업 데이터 비교 및 분석
app.post('/api/backup/analyze', authenticateToken, (req, res) => {
    const { filename } = req.body;
    const backupFilePath = path.join(backupDir, filename);
    
    if (!filename) {
        return res.status(400).json({ error: '분석할 백업 파일명을 제공해주세요.' });
    }
    
    if (!fs.existsSync(backupFilePath)) {
        return res.status(404).json({ error: '백업 파일을 찾을 수 없습니다.' });
    }
    
    const backupDb = new sqlite3.Database(backupFilePath, sqlite3.OPEN_READONLY, (err) => {
        if (err) {
            console.error('백업 DB 연결 오류:', err);
            return res.status(500).json({ error: '백업 파일 분석 실패' });
        }
        
        const analysis = {
            current: {},
            backup: {},
            differences: []
        };
        
        const tables = ['schools', 'meal_data', 'upload_history', 'settlement_data'];
        let completed = 0;
        
        tables.forEach(tableName => {
            // 현재 DB 테이블 카운트
            db.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (currentErr, currentRow) => {
                if (!currentErr) {
                    analysis.current[tableName] = currentRow.count;
                }
                
                // 백업 DB 테이블 카운트
                backupDb.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (backupErr, backupRow) => {
                    if (!backupErr) {
                        analysis.backup[tableName] = backupRow.count;
                        
                        const currentCount = analysis.current[tableName] || 0;
                        const backupCount = backupRow.count || 0;
                        const diff = currentCount - backupCount;
                        
                        if (diff !== 0) {
                            analysis.differences.push({
                                table: tableName,
                                current: currentCount,
                                backup: backupCount,
                                difference: diff,
                                needsRestore: diff < 0
                            });
                        }
                    }
                    
                    completed++;
                    if (completed === tables.length) {
                        backupDb.close();
                        res.json({
                            analysis: analysis,
                            hasDifferences: analysis.differences.length > 0,
                            message: analysis.differences.length > 0 ? 
                                '데이터 차이가 발견되었습니다. 선택적 복원을 권장합니다.' : 
                                '모든 데이터가 일치합니다.'
                        });
                    }
                });
            });
        });
    });
});

// 선택적 데이터 복원
app.post('/api/backup/restore-selective', authenticateToken, (req, res) => {
    const { filename, tables } = req.body;
    const backupFilePath = path.join(backupDir, filename);
    
    if (!filename || !tables || !Array.isArray(tables)) {
        return res.status(400).json({ error: '복원할 파일명과 테이블 목록을 제공해주세요.' });
    }
    
    if (!fs.existsSync(backupFilePath)) {
        return res.status(404).json({ error: '백업 파일을 찾을 수 없습니다.' });
    }
    
    const backupDb = new sqlite3.Database(backupFilePath, sqlite3.OPEN_READONLY, (err) => {
        if (err) {
            console.error('백업 DB 연결 오류:', err);
            return res.status(500).json({ error: '백업 파일 접근 실패' });
        }
        
        console.log(`🔄 선택적 복원 시작: ${tables.join(', ')}`);
        
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            
            let completedTables = 0;
            const restoreResults = {};
            
            tables.forEach(tableName => {
                if (!['meal_data', 'upload_history', 'settlement_data'].includes(tableName)) {
                    restoreResults[tableName] = { status: 'skipped', message: '지원되지 않는 테이블' };
                    completedTables++;
                    return;
                }
                
                // 백업에서 데이터 조회
                backupDb.all(`SELECT * FROM ${tableName}`, [], (selectErr, rows) => {
                    if (selectErr) {
                        console.error(`❌ ${tableName} 조회 오류:`, selectErr);
                        restoreResults[tableName] = { status: 'error', message: selectErr.message };
                        completedTables++;
                        return;
                    }
                    
                    if (rows.length === 0) {
                        restoreResults[tableName] = { status: 'empty', message: '복원할 데이터가 없음' };
                        completedTables++;
                        return;
                    }
                    
                    // 현재 테이블 데이터 삭제 (선택적)
                    db.run(`DELETE FROM ${tableName}`, function(deleteErr) {
                        if (deleteErr) {
                            console.error(`❌ ${tableName} 삭제 오류:`, deleteErr);
                            restoreResults[tableName] = { status: 'error', message: '기존 데이터 삭제 실패' };
                        } else {
                            console.log(`🗑️ ${tableName} 기존 데이터 삭제: ${this.changes}개`);
                            
                            // 데이터 삽입
                            if (tableName === 'meal_data') {
                                const insertStmt = db.prepare(`
                                    INSERT INTO meal_data (
                                        school_id, inspection_date, meal_date, meal_type, food_item,
                                        unit_info, attribute_info, quantity, product_name,
                                        unit_price, selling_price, total_amount, order_checked,
                                        created_at, updated_at, updated_by
                                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                `);
                                
                                let insertCount = 0;
                                rows.forEach(row => {
                                    insertStmt.run([
                                        row.school_id, row.inspection_date, row.meal_date, row.meal_type, row.food_item,
                                        row.unit_info, row.attribute_info, row.quantity, row.product_name,
                                        row.unit_price, row.selling_price, row.total_amount, row.order_checked,
                                        row.created_at, row.updated_at, row.updated_by
                                    ], function(insertErr) {
                                        if (!insertErr) insertCount++;
                                    });
                                });
                                
                                insertStmt.finalize();
                                restoreResults[tableName] = { 
                                    status: 'success', 
                                    message: `${insertCount}개 레코드 복원됨`
                                };
                                
                            } else if (tableName === 'upload_history') {
                                const insertStmt = db.prepare(`
                                    INSERT INTO upload_history (school_id, original_filename, upload_timestamp, data_count, created_at)
                                    VALUES (?, ?, ?, ?, ?)
                                `);
                                
                                let insertCount = 0;
                                rows.forEach(row => {
                                    insertStmt.run([
                                        row.school_id, row.original_filename, row.upload_timestamp, row.data_count, row.created_at
                                    ], function(insertErr) {
                                        if (!insertErr) insertCount++;
                                    });
                                });
                                
                                insertStmt.finalize();
                                restoreResults[tableName] = { 
                                    status: 'success', 
                                    message: `${insertCount}개 레코드 복원됨`
                                };
                            }
                        }
                        
                        completedTables++;
                        
                        // 모든 테이블 처리 완료
                        if (completedTables === tables.length) {
                            db.run('COMMIT', (commitErr) => {
                                backupDb.close();
                                
                                if (commitErr) {
                                    console.error('트랜잭션 커밋 오류:', commitErr);
                                    res.status(500).json({ error: '데이터 복원 커밋 실패' });
                                } else {
                                    console.log('✅ 선택적 복원 완료');
                                    res.json({
                                        message: '선택적 데이터 복원이 완료되었습니다.',
                                        results: restoreResults
                                    });
                                }
                            });
                        }
                    });
                });
            });
        });
    });
});

// 전체 백업 파일 복원 (개선된 방식) - 디버그 로깅 추가
app.post('/api/backup/restore', authenticateToken, (req, res) => {
    console.log('🔄 복원 API 호출 시작:', req.user?.username, new Date().toISOString());
    console.log('요청 데이터:', req.body);
    
    const { filename } = req.body;
    const backupFilePath = path.join(backupDir, filename);
    
    console.log('파일 경로:', backupFilePath);
    
    if (!filename) {
        console.log('❌ 복원 오류: 파일명 없음');
        return res.status(400).json({ success: false, error: '복원할 파일명을 제공해주세요.' });
    }
    
    if (!fs.existsSync(backupFilePath)) {
        console.log('❌ 복원 오류: 백업 파일 없음:', backupFilePath);
        return res.status(404).json({ success: false, error: '백업 파일을 찾을 수 없습니다.' });
    }
    
    console.log(`🔄 백업 복원 시작: ${filename}`);
    
    // 먼저 백업 파일의 유효성 검사
    console.log('📋 백업 파일 유효성 검사 시작...');
    const testDb = new sqlite3.Database(backupFilePath, sqlite3.OPEN_READONLY, (err) => {
        if (err) {
            console.error('❌ 백업 파일 검증 실패:', err);
            return res.status(400).json({ success: false, error: '백업 파일이 손상되었거나 유효하지 않습니다.', details: err.message });
        }
        
        console.log('✅ 백업 파일 연결 성공');
        
        // 백업 파일의 테이블 구조 확인
        testDb.all("SELECT name FROM sqlite_master WHERE type='table'", [], (tableErr, tables) => {
            if (tableErr) {
                console.error('❌ 백업 파일 테이블 조회 실패:', tableErr);
                testDb.close();
                return res.status(400).json({ error: '백업 파일 구조를 확인할 수 없습니다.' });
            }
            
            const tableNames = tables.map(t => t.name);
            const requiredTables = ['schools', 'admins', 'meal_data'];
            const missingTables = requiredTables.filter(t => !tableNames.includes(t));
            
            if (missingTables.length > 0) {
                console.error('❌ 필수 테이블 누락:', missingTables);
                testDb.close();
                return res.status(400).json({ 
                    error: `백업 파일에 필수 테이블이 누락되었습니다: ${missingTables.join(', ')}` 
                });
            }
            
            // 백업 파일 데이터 개수 확인
            let tableCheckCount = 0;
            const backupInfo = {};
            
            ['schools', 'meal_data', 'upload_history', 'settlement_data', 'admins'].forEach(tableName => {
                testDb.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (countErr, row) => {
                    if (!countErr) {
                        backupInfo[tableName] = row.count;
                        console.log(`📊 백업 파일 - ${tableName}: ${row.count}개`);
                    }
                    
                    tableCheckCount++;
                    if (tableCheckCount === 5) {
                        testDb.close();
                        
                        // 실제 복원 진행
                        performRestore(backupFilePath, filename, backupInfo, res);
                    }
                });
            });
        });
    });
});

// 실제 복원 실행 함수 - 수정된 버전 (로그아웃 문제 해결)
function performRestore(backupFilePath, filename, backupInfo, res) {
    try {
        console.log('🔄 복원 프로세스 시작...');
        
        // 1. 현재 데이터베이스 백업 (안전을 위해)
        const currentBackupName = `restore_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
        const currentBackupPath = path.join(backupDir, currentBackupName);
        
        if (fs.existsSync(dbPath)) {
            fs.copyFileSync(dbPath, currentBackupPath);
            console.log(`💾 현재 DB 안전 백업 완료: ${currentBackupName}`);
        }
        
        // 2. DB 연결을 끊지 않고 데이터를 교체하는 방식으로 변경
        console.log('🔄 데이터 교체 방식으로 복원 진행...');
        
        // 백업 DB에서 데이터 읽기
        const backupDb = new sqlite3.Database(backupFilePath, sqlite3.OPEN_READONLY, (err) => {
            if (err) {
                console.error('❌ 백업 DB 연결 실패:', err);
                return res.status(500).json({ success: false, error: '백업 파일 연결 실패: ' + err.message });
            }
            
            console.log('✅ 백업 DB 연결 성공');
            
            // 중요: try-catch로 감싸서 예외 처리
            try {
                performDataRestore(backupDb, filename, backupInfo, currentBackupName, res);
            } catch (restoreError) {
                console.error('❌ 데이터 복원 중 예외 발생:', restoreError);
                backupDb.close();
                return res.status(500).json({ success: false, error: '데이터 복원 중 오류 발생: ' + restoreError.message });
            }
        });
        
    } catch (error) {
        console.error('❌ 백업 파일 복원 오류:', error);
        res.status(500).json({ error: '백업 파일 복원 실패: ' + error.message });
    }
}

// 데이터 복원 실행 (DB 연결을 유지하면서 데이터만 교체)
function performDataRestore(backupDb, filename, backupInfo, currentBackupName, res) {
    console.log('🔄 데이터 복원 함수 시작:', filename);
    
    // 응답 중복 전송 방지 플래그
    let responseAlreadySent = false;
    
    // 복원할 테이블 목록 (admins 제외하여 로그인 정보 유지)
    const tablesToRestore = ['schools', 'meal_data', 'settlement_data', 'upload_history', 'products', 'change_history', 'backup_history'];
    let restoredTables = 0;
    const restoreResults = {};
    
    // 안전한 응답 전송 함수
    const safeResponse = (statusCode, data) => {
        if (!responseAlreadySent && res && !res.headersSent) {
            responseAlreadySent = true;
            console.log('📤 응답 전송:', statusCode, Object.keys(data));
            return res.status(statusCode).json(data);
        } else {
            console.log('⚠️ 중복 응답 시도 방지:', statusCode, responseAlreadySent, res?.headersSent);
        }
    };
    
    // 백업 파일에서 사용 가능한 테이블 확인
    backupDb.all("SELECT name FROM sqlite_master WHERE type='table'", [], (tableCheckErr, availableTables) => {
        if (tableCheckErr) {
            console.error('❌ 백업 파일 테이블 목록 확인 실패:', tableCheckErr);
            return safeResponse(500, { 
                success: false,
                error: '백업 파일 구조 확인 실패: ' + tableCheckErr.message 
            });
        }
        
        const availableTableNames = availableTables.map(t => t.name);
        console.log('📋 백업 파일 사용 가능한 테이블:', availableTableNames);
        
        // 실제로 복원할 수 있는 테이블만 필터링
        const actualTablesToRestore = tablesToRestore.filter(table => availableTableNames.includes(table));
        console.log('📋 실제 복원할 테이블:', actualTablesToRestore);
        
        if (actualTablesToRestore.length === 0) {
            return safeResponse(400, {
                success: false,
                error: '복원할 수 있는 테이블이 없습니다.',
                details: `필요한 테이블: ${tablesToRestore.join(', ')}\n사용 가능한 테이블: ${availableTableNames.join(', ')}`
            });
        }
        
        performTableRestore(actualTablesToRestore);
        });
        
    function performTableRestore(tablesToRestore) {
        console.log('🔄 테이블별 데이터 복원 시작...');
        
        // 트랜잭션 시작
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            
            let completedTables = 0;
            
            // 각 테이블을 순차적으로 복원
            function restoreTable(index) {
                if (index >= tablesToRestore.length) {
                    finishRestore();
                    return;
                }
                
                const tableName = tablesToRestore[index];
                console.log(`📋 ${tableName} 테이블 복원 중... (${index + 1}/${tablesToRestore.length})`);
                
                // 백업에서 데이터 읽기
                backupDb.all(`SELECT * FROM ${tableName}`, [], (selectErr, backupData) => {
                    if (selectErr) {
                        console.error(`❌ ${tableName} 백업 데이터 조회 실패:`, selectErr);
                        restoreResults[tableName] = { status: 'error', message: '백업 데이터 조회 실패' };
                        restoreTable(index + 1);
                        return;
                    }
                    
                    if (!backupData || backupData.length === 0) {
                        console.log(`ℹ️ ${tableName} - 백업 데이터 없음`);
                        restoreResults[tableName] = { status: 'skipped', message: '백업 데이터 없음' };
                        restoreTable(index + 1);
                        return;
                    }
                    
                    // 현재 테이블 데이터 삭제
                    db.run(`DELETE FROM ${tableName}`, function(deleteErr) {
                        if (deleteErr) {
                            console.error(`❌ ${tableName} 삭제 오류:`, deleteErr);
                            restoreResults[tableName] = { status: 'error', message: '기존 데이터 삭제 실패' };
                            restoreTable(index + 1);
                            return;
                        }
                        
                        console.log(`🗑️ ${tableName} 기존 데이터 삭제: ${this.changes}개`);
                        
                        // 데이터 삽입
                        if (backupData.length > 0) {
                            const columns = Object.keys(backupData[0]);
                            const placeholders = columns.map(() => '?').join(', ');
                            const insertSQL = `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
                            
                            let insertedCount = 0;
                            let insertErrors = 0;
                            
                            // 배치 삽입
                            const insertData = () => {
                                if (insertedCount + insertErrors >= backupData.length) {
                                    // 테이블 복원 완료
                                    if (insertErrors === 0) {
                                        restoreResults[tableName] = { 
                                            status: 'success', 
                                            inserted: insertedCount,
                                            message: `${insertedCount}개 복원 완료` 
                                        };
                                        console.log(`✅ ${tableName} 복원 완료: ${insertedCount}개`);
                                    } else {
                                        restoreResults[tableName] = { 
                                            status: 'partial', 
                                            inserted: insertedCount,
                                            errors: insertErrors,
                                            message: `${insertedCount}개 복원, ${insertErrors}개 오류` 
                                        };
                                        console.log(`⚠️ ${tableName} 부분 복원: ${insertedCount}개 성공, ${insertErrors}개 실패`);
                                    }
                                    restoreTable(index + 1);
                                    return;
                                }
                                
                                const row = backupData[insertedCount + insertErrors];
                                const values = columns.map(col => row[col]);
                                
                                db.run(insertSQL, values, function(insertErr) {
                                    if (insertErr) {
                                        console.error(`❌ ${tableName} 행 삽입 오류:`, insertErr.message);
                                        insertErrors++;
                                    } else {
                                        insertedCount++;
                                    }
                                    insertData();
                                });
                            };
                            
                            insertData();
                        } else {
                            restoreResults[tableName] = { status: 'skipped', message: '복원할 데이터 없음' };
                            restoreTable(index + 1);
                        }
                    });
                });
            }
            
            // 복원 시작
            restoreTable(0);
            
            function finishRestore() {
                // 백업 DB 연결 종료
                backupDb.close((closeErr) => {
                    if (closeErr) {
                        console.error('백업 DB 연결 종료 오류:', closeErr);
                    }
                });
                
                // 복원 결과 검증
                verifyRestore(backupInfo, (verifyResult) => {
                    if (verifyResult.success) {
                        db.run('COMMIT');
                        console.log('🎉 데이터 복원 및 검증 완료!');
                        
                        // 백업 히스토리 기록
                        db.run(`
                            INSERT INTO backup_history (backup_type, file_path, status, created_at)
                            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                        `, ['restore', filename, 'success'], (historyErr) => {
                            if (historyErr) {
                                console.error('⚠️ 백업 히스토리 기록 실패:', historyErr);
                            }
                        });
                        
                        safeResponse(200, {
                            success: true,
                            message: `백업 파일 "${filename}"로 성공적으로 복원되었습니다.`,
                            backupInfo: backupInfo,
                            verifyResult: verifyResult,
                            restoreResults: restoreResults,
                            currentBackup: currentBackupName,
                            recommendation: '복원이 완료되었습니다. 새로고침(F5)하여 변경사항을 확인하세요.'
                        });
                        
                    } else {
                        db.run('ROLLBACK');
                        console.error('❌ 복원 검증 실패:', verifyResult.error);
                        
                        safeResponse(500, {
                            success: false,
                            error: '복원 후 데이터 검증에 실패했습니다.',
                            details: verifyResult.error,
                            restoreResults: restoreResults
                        });
                    }
                });
            }
        });
    }
}

// 복원 결과 검증 함수
function verifyRestore(expectedData, callback) {
    console.log('🔍 복원 결과 검증 중...');
    
    const verifyResult = { success: true, details: {}, error: null };
    let checkCount = 0;
    const tablesToCheck = ['schools', 'meal_data', 'upload_history', 'settlement_data', 'admins'];
    
    tablesToCheck.forEach(tableName => {
        db.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (err, row) => {
            if (err) {
                verifyResult.success = false;
                verifyResult.error = `${tableName} 테이블 확인 실패: ${err.message}`;
            } else {
                const actualCount = row.count;
                const expectedCount = expectedData[tableName] || 0;
                
                verifyResult.details[tableName] = {
                    expected: expectedCount,
                    actual: actualCount,
                    match: actualCount === expectedCount
                };
                
                if (actualCount !== expectedCount && expectedCount > 0) {
                    console.log(`⚠️ ${tableName}: 예상 ${expectedCount}개, 실제 ${actualCount}개`);
                } else if (actualCount > 0) {
                    console.log(`✅ ${tableName}: ${actualCount}개 복원 확인`);
                }
            }
            
            checkCount++;
            if (checkCount === tablesToCheck.length) {
                callback(verifyResult);
            }
        });
    });
}

// =================== 기존 API 수정 ===================

// 기존 급식 데이터 조회 API에 미발주 필터링 추가 - loadCalendar 함수에서 사용됨
app.listen(PORT, () => {
    log('info', '🚀 학교급식 정산시스템 서버 시작 완료!');
    log('info', `📡 포트: ${PORT}`);
    log('info', `🌐 접속 주소: http://localhost:${PORT}`);
    log('info', '👤 기본 관리자: admin / admin123');
    log('debug', `📊 데이터베이스: ${dbPath}`);
    log('debug', `📁 업로드 폴더: ${uploadDir}`);
    log('debug', `💾 백업 폴더: ${backupDir}`);
    
    // 자동 백업 스케줄러 설정 (매일 새벽 12시)
    cron.schedule('0 0 * * *', () => {
        log('info', '⏰ 자동 백업 스케줄 실행: 새벽 12시');
        performAutoBackup();
    }, {
        scheduled: true,
        timezone: "Asia/Seoul"
    });
    
    log('info', '✅ 자동 백업 스케줄러 활성화됨 (매일 새벽 12시)');
});

// graceful shutdown
process.on('SIGINT', () => {
    log('info', '\n🛑 서버를 종료합니다...');
    db.close((err) => {
        if (err) {
            console.error('데이터베이스 종료 오류:', err.message);
        } else {
            log('info', '✅ 데이터베이스 연결이 해제되었습니다.');
        }
        process.exit(0);
    });
});