package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Run struct { ID string `json:"run_id"`; Status string `json:"status"`; Started time.Time `json:"started_at"`; Repository string `json:"repository,omitempty"`; CommitSHA string `json:"commit_sha,omitempty"`; Profile string `json:"profile,omitempty"`; Diff map[string]any `json:"diff,omitempty"`; Error string `json:"error,omitempty"` }
type startRequest struct { Repository string `json:"repository"`; CommitSHA string `json:"commit_sha"`; Profile string `json:"profile"` }
type Server struct { mu sync.RWMutex; runMu sync.Mutex; runs map[string]*Run; compose string; dbURL string; repo string }
func (s *Server) respond(w http.ResponseWriter, v any, code int) { w.Header().Set("Content-Type","application/json"); w.WriteHeader(code); _=json.NewEncoder(w).Encode(v) }
func (s *Server) snapshot(ctx context.Context) (map[string][]json.RawMessage,error) {
 p,err:=pgxpool.New(ctx,s.dbURL); if err!=nil{return nil,err}; defer p.Close()
 rows,err:=p.Query(ctx,`SELECT table_schema,table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1,2`); if err!=nil{return nil,err}; defer rows.Close()
	out:=map[string][]json.RawMessage{}
	for rows.Next(){ var schema,table string; if err=rows.Scan(&schema,&table);err!=nil{return nil,err}; q:=fmt.Sprintf(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM %q.%q t`,schema,table); var data []byte; if err=p.QueryRow(ctx,q).Scan(&data);err!=nil{return nil,err}; var tableRows []json.RawMessage; if err=json.Unmarshal(data,&tableRows);err!=nil{return nil,err}; out[schema+"."+table]=tableRows }
	var schemaRows []json.RawMessage
	schemaData,err:=p.Query(ctx,`SELECT jsonb_build_object('schema',table_schema,'table',table_name,'column',column_name,'type',data_type,'nullable',is_nullable) FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`);if err!=nil{return nil,err};for schemaData.Next(){var data []byte;if err=schemaData.Scan(&data);err!=nil{schemaData.Close();return nil,err};schemaRows=append(schemaRows,data)};if err=schemaData.Err();err!=nil{schemaData.Close();return nil,err};schemaData.Close();out["__schema__"]=schemaRows
 return out,rows.Err()
}
func (s *Server) start(w http.ResponseWriter,r *http.Request) { if r.Method!=http.MethodPost {http.Error(w,"POST required",405);return}; id:=strings.TrimSpace(r.URL.Query().Get("run_id"));req:=startRequest{};if r.Body!=nil{_ = json.NewDecoder(http.MaxBytesReader(w,r.Body,16*1024)).Decode(&req)};if id==""||strings.ContainsAny(id,"/\\.. "){http.Error(w,"invalid run_id",400);return};if req.Repository!=""&&!strings.Contains(req.Repository,"/"){http.Error(w,"repository must be owner/name",400);return};s.mu.Lock();if run,ok:=s.runs[id];ok{copyRun:=*run;s.mu.Unlock();s.respond(w,&copyRun,200);return};run:=&Run{ID:id,Status:"starting",Started:time.Now().UTC(),Repository:req.Repository,CommitSHA:req.CommitSHA,Profile:req.Profile};s.runs[id]=run;copyRun:=*run;s.mu.Unlock();go s.execute(id);s.respond(w,&copyRun,202) }
func rowKey(v json.RawMessage)string{sum:=sha256.Sum256(v);return hex.EncodeToString(sum[:])}
func diff(before,after map[string][]json.RawMessage)map[string]any{tables:=map[string]any{};names:=map[string]bool{};for n:=range before{names[n]=true};for n:=range after{names[n]=true};ins,del:=0,0;for n:=range names{a:=map[string]int{};b:=map[string]int{};for _,r:=range before[n]{a[rowKey(r)]++};for _,r:=range after[n]{b[rowKey(r)]++};added,removed:=[]string{},[]string{};for k,c:=range b{for i:=a[k];i<c;i++{added=append(added,k)}};for k,c:=range a{for i:=b[k];i<c;i++{removed=append(removed,k)}};sort.Strings(added);sort.Strings(removed);ins+=len(added);del+=len(removed);if len(added)+len(removed)>0{tables[n]=map[string]any{"inserted":added,"deleted":removed}}};return map[string]any{"inserted":ins,"deleted":del,"tables":tables}}
func (s *Server) execute(id string){s.runMu.Lock();defer s.runMu.Unlock();ctx,cancel:=context.WithTimeout(context.Background(),3*time.Minute);defer cancel();s.mu.RLock();run:=s.runs[id];s.mu.RUnlock();set:=func(status,err string,d map[string]any){s.mu.Lock();run.Status=status;run.Error=err;run.Diff=d;s.mu.Unlock()};dir:=filepath.Dir(s.compose);cmd:=exec.CommandContext(ctx,"docker","compose","-f",s.compose,"-p","vp_"+id,"up","-d","--build","--wait","--wait-timeout","60");cmd.Dir=dir;if b,e:=cmd.CombinedOutput();e!=nil{set("error",fmt.Sprintf("compose up: %v: %s",e,b),nil);return};defer func(){down:=exec.CommandContext(context.Background(),"docker","compose","-f",s.compose,"-p","vp_"+id,"down","-v");down.Dir=dir;if b,e:=down.CombinedOutput();e!=nil{set("error",fmt.Sprintf("teardown: %v: %s",e,b),nil)}}();before,e:=s.snapshot(ctx);if e!=nil{set("error",e.Error(),nil);return};set("running","",nil);npm:="npm";if runtime.GOOS=="windows"{npm="npm.cmd"};test:=exec.CommandContext(ctx,npm,"run","test:e2e");test.Dir=s.repo;test.Env=append(os.Environ(),"DEMO_URL=http://127.0.0.1:3001");if run.Profile=="payments-bug-injected"{test.Env=append(test.Env,"INJECT_DUPLICATE_BUG=1")};b,e:=test.CombinedOutput();after,ae:=s.snapshot(ctx);d:=map[string]any{};if ae==nil{d=diff(before,after)};if e!=nil{set("failed",fmt.Sprintf("e2e: %v: %s",e,b),d);return};if ae!=nil{set("error",ae.Error(),d);return};set("passed","",d)}
func main(){ compose:=os.Getenv("VERIFYPLANE_COMPOSE");if compose==""{compose="../../docker-compose.yml"}; abs,_:=filepath.Abs(compose); repo:=os.Getenv("VERIFYPLANE_REPO");if repo==""{repo,_=filepath.Abs("../..")}; s:=&Server{runs:map[string]*Run{},compose:abs,repo:repo,dbURL:env("DATABASE_URL","postgres://verify:verify@127.0.0.1:5432/verify?sslmode=disable")}; mux:=http.NewServeMux();mux.HandleFunc("/health",func(w http.ResponseWriter,_ *http.Request){s.respond(w,map[string]string{"status":"ok"},200)});mux.HandleFunc("/runs",s.start);mux.HandleFunc("/runs/",func(w http.ResponseWriter,r *http.Request){id:=strings.TrimPrefix(r.URL.Path,"/runs/");s.mu.RLock();run:=s.runs[id];if run==nil{s.mu.RUnlock();http.NotFound(w,r);return};copyRun:=*run;s.mu.RUnlock();s.respond(w,&copyRun,200)});log.Fatal(http.ListenAndServe(env("ADDR","127.0.0.1:8081"),mux)) }
func env(k,d string)string{if v:=os.Getenv(k);v!=""{return v};return d}
