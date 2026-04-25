const express = require("express");
const cors = require("cors");
const fetch = require("node-fetch").default || require("node-fetch");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Файл для хранения истории аналитики (простая замена БД)
const ANALYTICS_FILE = path.join(__dirname, 'analytics_history.json');

// Вспомогательная функция для сохранения данных
function saveAnalytics(query, data) {
  let history = [];
  if (fs.existsSync(ANALYTICS_FILE)) {
    try {
      history = JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8'));
    } catch (e) {
      history = [];
    }
  }
  history.unshift({ timestamp: new Date(), query, summary: data });
  // Храним только последние 50 запросов
  if (history.length > 50) history = history.slice(0, 50);
  fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(history, null, 2));
}

// Вспомогательная функция для анализа вакансий
function analyzeVacancies(vacancies) {
  const salaries = [];
  const skillsMap = {};
  const citiesMap = {};

  vacancies.forEach(vac => {
    // Зарплаты
    if (vac.salary && (vac.salary.from || vac.salary.to)) {
      const from = vac.salary.from || 0;
      const to = vac.salary.to || from;
      const avg = (from + to) / 2;
      if (avg > 0) salaries.push(avg);
    }

    // Навыки
    if (vac.key_skills) {
      vac.key_skills.forEach(skill => {
        const name = skill.name || "Не указано";
        skillsMap[name] = (skillsMap[name] || 0) + 1;
      });
    }

    // Город
    const city = vac.area ? vac.area.name : "Не указано";
    citiesMap[city] = (citiesMap[city] || 0) + 1;
  });

  // Считаем среднюю зарплату
  const avgSalary = salaries.length > 0 
    ? Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length) 
    : 0;

  // Сортируем навыки и города по популярности
  const topSkills = Object.entries(skillsMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  const topCities = Object.entries(citiesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  return {
    totalVacancies: vacancies.length,
    avgSalary,
    salaryCurrency: vacancies.find(v => v.salary)?.currency || "RUR",
    topSkills,
    topCities,
    salaryDistribution: {
      min: salaries.length ? Math.min(...salaries) : 0,
      max: salaries.length ? Math.max(...salaries) : 0,
      median: salaries.length ? Math.round(salaries.sort((a,b)=>a-b)[Math.floor(salaries.length/2)]) : 0
    }
  };
}

// Основной эндпоинт прокси с аналитикой
app.get("/hh/vacancies", async (req, res) => {
  const { text, professional_role, industry, page, analyze } = req.query;

  let url = `https://api.hh.ru/vacancies?page=${page || 0}&per_page=100`;
  if (text) url += `&text=${encodeURIComponent(text)}`;
  if (professional_role) url += `&professional_role=${professional_role}`;
  if (industry) url += `&industry=${industry}`;

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'HH-Analytics-Service/1.0 (your-email@example.com)'
      }
    });
    
    if (!response.ok) {
      throw new Error(`HH API error: ${response.status} ${response.statusText}`);
    }
    
    const data = await response.json();
    
    // Если запрошен анализ (analyze=true)
    if (analyze === 'true' && data.items && data.items.length > 0) {
      const analytics = analyzeVacancies(data.items);
      saveAnalytics(text || "Все вакансии", analytics);
      res.json({ ...data, analytics });
    } else {
      res.json(data);
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Эндпоинт для получения истории аналитики
app.get("/api/history", (req, res) => {
  let history = [];
  if (fs.existsSync(ANALYTICS_FILE)) {
    try {
      history = JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8'));
    } catch (e) {
      history = [];
    }
  }
  res.json(history);
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
  console.log(`Откройте http://localhost:${PORT} для просмотра дашборда`);
});
