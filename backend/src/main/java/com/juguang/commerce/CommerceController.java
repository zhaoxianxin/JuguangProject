package com.juguang.commerce;

import com.juguang.auth.*;
import com.juguang.common.*;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;
import static com.juguang.common.Api.ok;

@RestController
public class CommerceController {
  final Commerce c;final Auth auth;final Media media;final Db db;final Idempotency idem;
  public CommerceController(Commerce c,Auth a,Media m,Db d,Idempotency i){this.c=c;auth=a;media=m;db=d;idem=i;}
  @GetMapping("/api/v1/store/products") Object products(@RequestParam String platform,
      @RequestParam(defaultValue="false") boolean previewCredits){
    return ok(c.products(platform,previewCredits));
  }
  @GetMapping("/api/v1/me/wallet") Object wallet(HttpServletRequest q){return ok(c.wallet(auth.user(q,true)));}
  @GetMapping("/api/v1/me/credits") Object ledger(@ModelAttribute AdminPage.Query paging,HttpServletRequest q){return ok(c.ledger(auth.user(q,true),paging));}
  @GetMapping("/api/v1/episodes/{id}/access") Object access(@PathVariable long id,HttpServletRequest q){return ok(c.access(auth.user(q,false),media.playable(id)));}
  @PostMapping("/api/v1/episodes/{id}/unlock") Object unlock(@PathVariable long id,HttpServletRequest q){return ok(c.unlock(auth.user(q,true),media.playable(id)));}
  public record Purchase(@NotBlank @Pattern(regexp="APPLE|GOOGLE") String platform,@NotBlank @Size(max=180) String productId,@NotBlank @Size(max=30000) String proof){}
  @PostMapping("/api/v1/store/purchases/verify") Object purchase(@Valid @RequestBody Purchase p,HttpServletRequest q){
    long uid=auth.user(q,true);auth.rate("store-verify:"+uid,60,30);
    var verified=c.verify(p.platform(),p.productId(),p.proof());
    Object result=c.grant(uid,verified);
    // Entitlement commits BEFORE acknowledge/consume. A crash here is safe to retry.
    c.finish(uid,verified);return ok(result);
  }
  @GetMapping("/admin/v1/store/products") Object adminProducts(@ModelAttribute AdminPage.Query paging,HttpServletRequest q){
    auth.admin(q,"commerce:read");return ok(AdminPage.query(db,paging,"SELECT * FROM store_product ORDER BY id DESC","SELECT COUNT(*) n FROM store_product",100,c::rows));}
  @PostMapping("/admin/v1/store/products") Object create(@RequestBody Commerce.Product p,HttpServletRequest q){return ok(c.save(null,p,auth.admin(q,"commerce:write")));}
  @PatchMapping("/admin/v1/store/products/{id}") Object update(@PathVariable long id,@RequestBody Commerce.Product p,HttpServletRequest q){return ok(c.save(id,p,auth.admin(q,"commerce:write")));}
  @GetMapping("/admin/v1/store/purchases") Object purchases(@ModelAttribute AdminPage.Query paging,HttpServletRequest q){
    auth.admin(q,"commerce:read");return ok(AdminPage.query(db,paging,"SELECT s.id,s.user_id,p.name,p.kind,s.platform,s.credits_granted,s.expires_at,s.revoked,s.completed,s.environment,s.created_at FROM store_purchase s JOIN store_product p ON p.id=s.product_id ORDER BY s.id DESC","SELECT COUNT(*) n FROM store_purchase",100,c::rows));}
  @GetMapping("/admin/v1/store/credits") Object credits(@ModelAttribute AdminPage.Query paging,HttpServletRequest q){
    auth.admin(q,"commerce:read");return ok(AdminPage.query(db,paging,"SELECT id,user_id,delta,balance_after,reason,created_at FROM credit_ledger ORDER BY id DESC","SELECT COUNT(*) n FROM credit_ledger",100,c::rows));}
}
